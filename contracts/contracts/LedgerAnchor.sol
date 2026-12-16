// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Write-once registry of cycle hashes. The off-chain ledger can be audited against it: any edit to the database changes the hash.
contract LedgerAnchor is Ownable {
    mapping(bytes32 => mapping(uint256 => bytes32)) public anchors;
    event Anchored(bytes32 indexed circleId, uint256 indexed cycleNo, bytes32 hash);
    constructor(address owner_) Ownable(owner_) {}
    function anchor(bytes32 circleId, uint256 cycleNo, bytes32 hash) external onlyOwner {
        require(hash != bytes32(0), "empty hash");
        require(anchors[circleId][cycleNo] == bytes32(0), "already anchored");
        anchors[circleId][cycleNo] = hash;
        emit Anchored(circleId, cycleNo, hash);
    }
}
