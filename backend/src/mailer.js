// Local delivery only. Never expose password-reset links in production logs.
export async function sendMail(to, subject, text) {
  if (process.env.NODE_ENV === "production") {
    console.error("Email delivery is not configured");
    return;
  }
  console.log("\n[local mail] to="+to+" subject="+subject+"\n"+text+"\n");
}
