// Starts a bot through the bots control (`pnpm bots`, 9511) and sets output.bot to its username
// and output.botId to its id. ACTION is queue, accept, challenge, room or idle; MODE, RATED
// ("1" or "0"), RATING, SPEED (ms per answer), FROM, TO and CODE are optional.
function given(name) {
    try {
        var value = eval(name);
        return value === "" ? undefined : value;
    } catch {
        return undefined;
    }
}
var body = { action: ACTION };
if (given("MODE")) body.mode = MODE;
if (given("RATED")) body.rated = RATED === "1";
if (given("RATING")) body.rating = parseInt(RATING, 10);
if (given("SPEED")) body.speedMs = parseInt(SPEED, 10);
if (given("FROM")) body.from = FROM;
if (given("TO")) body.to = TO;
if (given("CODE")) body.code = CODE;
var reply = http.post("http://localhost:9511/bots", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
});
if (reply.status !== 200 && reply.status !== 201) {
    throw new Error("The bots control on 9511 didn't start a bot: " + reply.body);
}
output.bot = json(reply.body).username;
output.botId = json(reply.body).id;
