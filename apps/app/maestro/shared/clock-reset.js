// Puts the Worker's dev clock back to the real time.
http.post("http://localhost:9501/v1/dev/clock", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ offsetMs: 0 }),
});
