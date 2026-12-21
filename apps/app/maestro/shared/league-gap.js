// Between the end of USER's league week (Sunday 21:00 in their band) and the next week's start,
// XP counts toward no league. If the flow runs in that gap, the Worker's dev clock moves to an
// hour into the next week, so the daily that follows joins it.
var signIn = http.post("http://localhost:9501/v1/dev/sign-in", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: USER }),
});
if (signIn.status !== 200) throw new Error("No dev sign-in for " + USER + ": " + signIn.body);
var league = http.get("http://localhost:9501/v1/league", {
    headers: { Authorization: "Bearer " + json(signIn.body).jwt },
});
if (league.status !== 200) throw new Error("The league didn't load: " + league.body);
var week = json(league.body);
if (Date.now() >= Date.parse(week.endsAt)) {
    var at = new Date(Date.parse(week.startsAt) + 7 * 86400000 + 3600000);
    var clock = http.post("http://localhost:9501/v1/dev/clock", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ at: at.toISOString() }),
    });
    if (clock.status !== 200) throw new Error("The dev clock didn't move: " + clock.body);
}
