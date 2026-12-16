// Dev: prints the email. Production: swap for nodemailer / Resend / SES.
export async function sendMail(to, subject, text) {
  console.log(`\n[mail] to=${to} subject="${subject}"\n${text}\n`);
}
