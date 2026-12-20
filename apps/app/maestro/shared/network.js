// Takes the Android emulator offline or back online (ONLINE "1" or "0") through the device relay.
var reply = http.post(RELAY_URL + "/network", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ online: ONLINE === "1" }),
});
if (reply.status !== 200)
    throw new Error("The device relay couldn't change the network: " + reply.body);
