// Stops the bot output.botId started, through the bots control.
http.request("http://localhost:9511/bots/" + output.botId, { method: "DELETE" });
