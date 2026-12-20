// Sets the server's maintenance notice or minimum protocol through the Worker's development
// route on 9501, as the admin console would. MAINTENANCE is "1" or "0"; PROTOCOL is a version.
var body =
    typeof PROTOCOL !== "undefined" && PROTOCOL !== ""
        ? { key: "min_protocol", version: parseInt(PROTOCOL, 10) }
        : { key: "maintenance", on: MAINTENANCE === "1" };
var reply = http.post("http://localhost:9501/v1/dev/config", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
});
if (reply.status !== 200) throw new Error("The Worker didn't take the config: " + reply.body);
