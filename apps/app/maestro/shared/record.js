// Asks the device relay to record the screen for SECONDS into .tmp/motion/<platform>/NAME.mp4.
// It answers at once and records while the flow goes on.
var reply = http.post(RELAY_URL + "/record", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: NAME, seconds: parseInt(SECONDS, 10) }),
});
if (reply.status !== 202) throw new Error("The device relay couldn't record: " + reply.body);
