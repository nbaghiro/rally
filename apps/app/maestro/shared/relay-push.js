// Asks the device relay to deliver the first push past output.pushes to this device (a simulator
// notification on iOS, the push's deep link on Android). Fails if none reaches the sink in 10 s.
var reply = http.post(RELAY_URL + "/push", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ after: output.pushes }),
});
if (reply.status !== 200) throw new Error("No push was delivered: " + reply.body);
output.push = json(reply.body);
