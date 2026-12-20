// Sets output.pushes to the number of messages in the fakes' push sink, through the device relay.
var reply = http.get(RELAY_URL + "/push/count");
if (reply.status !== 200)
    throw new Error("The device relay on 9515 isn't answering: " + reply.body);
output.pushes = json(reply.body).count;
