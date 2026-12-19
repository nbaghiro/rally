// Asks the sign-in runner (scripts/signin-e2e.ts) for the code emailed to EMAIL. With the
// stand-ins the runner reads it from Mailpit; against Neon the person running the check types it.
// Sets output.code, or leaves it empty while the code hasn't arrived.
const reply = http.get(CODE_URL + "/code?email=" + encodeURIComponent(EMAIL));
output.code = reply.status === 200 ? json(reply.body).code : "";
