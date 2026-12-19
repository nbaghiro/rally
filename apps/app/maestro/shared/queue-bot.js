// Puts a bot in MODE's rated queue at RATING through the bots control (`pnpm bots`, 9511). It
// plays two games, taking the rematch, at a pace that leaves time for the trip to the home screen.
var rating = parseInt(String(RATING).replace(/[^0-9]/g, ""), 10) || 1200;
var reply = http.post("http://localhost:9511/bots", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
        action: "queue",
        mode: MODE,
        rated: true,
        rating: rating,
        rematch: true,
        games: 2,
        speedMs: 2500,
    }),
});
if (reply.status !== 200 && reply.status !== 201) {
    throw new Error("The bots control on 9511 didn't start a bot. Start it with pnpm bots.");
}
