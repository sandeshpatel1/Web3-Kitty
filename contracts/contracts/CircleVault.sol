// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title CircleVault: a rotating savings circle (chit fund / kitty) with on-chain custody.
/// Each cycle all members pay in, members bid a discount, the highest discount wins the pot, and the discount is shared
/// equally among all members as dividend. The owner can only pause new activity: there is NO function to move user funds.
contract CircleVault is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Phase { Open, Collecting, Bidding, Done, Cancelled }
    struct Circle {
        address creator; uint256 contribution; uint16 maxDiscountBps; uint8 size; uint8 cycle; Phase phase;
        uint64 period; uint64 biddingWindow; uint64 deadline; uint8 paid; uint16 bestBps; address bestBidder;
    }

    uint64 public constant GRACE = 7 days;
    IERC20 public immutable token;
    uint256 public circleCount;
    mapping(uint256 => Circle) public circles;
    mapping(uint256 => address[]) private _members;
    mapping(uint256 => mapping(address => bool)) public isMember;
    mapping(uint256 => mapping(address => bool)) public hasWon;
    mapping(uint256 => mapping(uint8 => mapping(address => bool))) public paidFor;
    mapping(uint256 => mapping(uint8 => mapping(address => bool))) public hasBid;
    mapping(address => uint256) public claimable;

    event CircleCreated(uint256 indexed id, address indexed creator, uint256 contribution, uint8 size);
    event Joined(uint256 indexed id, address indexed member);
    event Started(uint256 indexed id);
    event Contributed(uint256 indexed id, uint8 cycle, address indexed member);
    event BidPlaced(uint256 indexed id, uint8 cycle, address indexed member, uint16 bps);
    event CycleClosed(uint256 indexed id, uint8 cycle, address indexed winner, uint16 bps, uint256 payout, uint256 dividend);
    event Cancelled(uint256 indexed id);
    event Withdrawn(address indexed who, uint256 amount);

    constructor(IERC20 token_, address owner_) Ownable(owner_) { token = token_; }

    function createCircle(uint256 contribution, uint8 size, uint16 maxDiscountBps, uint64 period, uint64 biddingWindow)
        external whenNotPaused returns (uint256 id)
    {
        require(contribution > 0 && size >= 2 && size <= 50, "bad params");
        require(maxDiscountBps <= 5000, "max 50%");
        require(period >= 1 hours && biddingWindow >= 1 minutes, "bad timing");
        id = ++circleCount;
        circles[id] = Circle(msg.sender, contribution, maxDiscountBps, size, 0, Phase.Open, period, biddingWindow, 0, 0, 0, address(0));
        _add(id, msg.sender);
        emit CircleCreated(id, msg.sender, contribution, size);
    }

    function join(uint256 id) external whenNotPaused {
        Circle storage c = circles[id];
        require(c.phase == Phase.Open, "not open");
        require(!isMember[id][msg.sender], "already member");
        require(_members[id].length < c.size, "full");
        _add(id, msg.sender);
    }

    function start(uint256 id) external whenNotPaused {
        Circle storage c = circles[id];
        require(msg.sender == c.creator, "creator only");
        require(c.phase == Phase.Open && _members[id].length == c.size, "not ready");
        c.phase = Phase.Collecting; c.cycle = 1; c.deadline = uint64(block.timestamp) + c.period;
        emit Started(id);
    }

    function contribute(uint256 id) external whenNotPaused nonReentrant {
        Circle storage c = circles[id];
        require(c.phase == Phase.Collecting, "not collecting");
        require(isMember[id][msg.sender], "not member");
        require(!paidFor[id][c.cycle][msg.sender], "already paid");
        paidFor[id][c.cycle][msg.sender] = true;
        c.paid++;
        if (c.paid == c.size) { c.phase = Phase.Bidding; c.deadline = uint64(block.timestamp) + c.biddingWindow; }
        token.safeTransferFrom(msg.sender, address(this), c.contribution);
        emit Contributed(id, c.cycle, msg.sender);
    }

    function bid(uint256 id, uint16 bps) external {
        Circle storage c = circles[id];
        require(c.phase == Phase.Bidding && block.timestamp <= c.deadline, "bidding closed");
        require(isMember[id][msg.sender] && !hasWon[id][msg.sender], "not eligible");
        require(!hasBid[id][c.cycle][msg.sender], "already bid");
        require(bps <= c.maxDiscountBps, "above max");
        hasBid[id][c.cycle][msg.sender] = true;
        if (bps > c.bestBps || c.bestBidder == address(0)) { c.bestBps = bps; c.bestBidder = msg.sender; } // earliest wins ties
        emit BidPlaced(id, c.cycle, msg.sender, bps);
    }

    /// Creator can close any time; anyone can once the bidding window ends. No bids => first eligible member in join order.
    function close(uint256 id) external {
        Circle storage c = circles[id];
        require(c.phase == Phase.Bidding, "not bidding");
        require(msg.sender == c.creator || block.timestamp > c.deadline, "too early");
        address winner = c.bestBidder;
        address[] storage m = _members[id];
        if (winner == address(0)) { for (uint256 i; i < m.length; i++) if (!hasWon[id][m[i]]) { winner = m[i]; break; } }
        uint256 pot = c.contribution * c.size;
        uint256 dividend = (pot * c.bestBps / 10_000) / c.size;
        uint256 payout = pot - dividend * c.size;
        hasWon[id][winner] = true;
        claimable[winner] += payout;
        if (dividend > 0) for (uint256 i; i < m.length; i++) claimable[m[i]] += dividend;
        emit CycleClosed(id, c.cycle, winner, c.bestBps, payout, dividend);
        if (c.cycle == c.size) { c.phase = Phase.Done; }
        else { c.cycle++; c.paid = 0; c.bestBps = 0; c.bestBidder = address(0); c.phase = Phase.Collecting; c.deadline = uint64(block.timestamp) + c.period; }
    }

    /// Escape hatch: if members stop paying, after deadline + grace everyone gets the current cycle's payments back.
    function cancelStuck(uint256 id) external {
        Circle storage c = circles[id];
        require(c.phase == Phase.Collecting && block.timestamp > c.deadline + GRACE, "not stuck");
        c.phase = Phase.Cancelled;
        address[] storage m = _members[id];
        for (uint256 i; i < m.length; i++) if (paidFor[id][c.cycle][m[i]]) claimable[m[i]] += c.contribution;
        emit Cancelled(id);
    }

    /// Pull payments: works even while paused, so funds are never trapped.
    function withdraw() external nonReentrant {
        uint256 amt = claimable[msg.sender];
        require(amt > 0, "nothing to withdraw");
        claimable[msg.sender] = 0;
        token.safeTransfer(msg.sender, amt);
        emit Withdrawn(msg.sender, amt);
    }

    function members(uint256 id) external view returns (address[] memory) { return _members[id]; }
    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }

    function _add(uint256 id, address who) private { isMember[id][who] = true; _members[id].push(who); emit Joined(id, who); }
}
