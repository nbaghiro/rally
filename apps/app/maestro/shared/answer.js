// Works out the Sprint question copied from the screen and sets output.n (digits), output.neg
// and output.d0 to output.d3 for the keypad taps.
var t = String(maestro.copiedText || "")
    .replace(/−/g, "-")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/[^0-9+\-*/ ]/g, "");
var m = t.match(/(-?\d+)\s*([+\-*/])\s*(-?\d+)/);
var a = "";
if (m) {
    var x = parseInt(m[1], 10);
    var y = parseInt(m[3], 10);
    var r = m[2] === "+" ? x + y : m[2] === "-" ? x - y : m[2] === "*" ? x * y : Math.round(x / y);
    a = String(r);
}
output.neg = a.charAt(0) === "-" ? "1" : "0";
a = a.replace("-", "");
output.n = String(a.length);
output.d0 = a.charAt(0);
output.d1 = a.charAt(1);
output.d2 = a.charAt(2);
output.d3 = a.charAt(3);
