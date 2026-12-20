// Turns the answer answer.js worked out into a wrong one of the same length, by changing its last
// digit, so the keypad submits it and the lock follows.
var n = parseInt(output.n, 10);
var key = "d" + (n - 1);
output[key] = String((parseInt(output[key], 10) + 1) % 10);
if (n === 1 && output.d0 === "0") output.d0 = "1";
