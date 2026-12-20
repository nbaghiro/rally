// Moves the Worker's dev clock to MINUTES after the end of USER's league week, before the hourly
// job settles it. Reads the week's end from the league route as that player.
var signIn = http.post("http://localhost:9501/v1/dev/sign-in", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: USER }),
});
if (signIn.status !== 200) throw new Error("No dev sign-in for " + USER + ": " + signIn.body);
var league = http.get("http://localhost:9501/v1/league", {
    headers: { Authorization: "Bearer " + json(signIn.body).jwt },
});
if (league.status !== 200) throw new Error("The league didn't load: " + league.body);
var at = new Date(Date.parse(json(league.body).endsAt) + parseInt(MINUTES, 10) * 60000);
var clock = http.post("http://localhost:9501/v1/dev/clock", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ at: at.toISOString() }),
});
if (clock.status !== 200) throw new Error("The dev clock didn't move: " + clock.body);
