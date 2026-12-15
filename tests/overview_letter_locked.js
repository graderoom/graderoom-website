// Regression check: when PowerSchool is locked, the overview letter grade must
// come from the stored overall_letter, not from the calculated percent.
// Run with: node tests/overview_letter_locked.js
const fs = require("fs");
const assert = require("assert");
const path = require("path");

const file = path.join(__dirname, "..", "public", "js", "authorized_index.js");
const line = fs.readFileSync(file, "utf8").split("\n").find(l => l.includes("let [overallGrade, overallLetter] ="));
assert.ok(line, "overallGrade/overallLetter line not found in authorized_index.js");

// Right-hand side of the destructuring assignment, without the trailing semicolon.
const rhs = line.slice(line.indexOf("=", line.indexOf("let [overallGrade")) + 1).trim().replace(/;$/, "");
const evaluate = new Function("correctCalc", "_data", "i", "grade", "getLetterGrade", "return " + rhs + ";");

const getLetterGrade = g => (g >= 90 ? "A" : g >= 80 ? "B" : "C");

// Locked: calculated grade is 95 but the stored letter is B+. Stored letter must win.
const locked = evaluate(() => false, [{ps_locked: true, overall_letter: "B+", overall_percent: 85}], 0, 95, getLetterGrade);
assert.deepStrictEqual(locked, [95, "B+"], `Expected overall letter B+ but got ${locked[1]}`);

// Locked with no stored letter: fall back to the calculated letter.
const lockedNoLetter = evaluate(() => false, [{ps_locked: true, overall_percent: 85}], 0, 95, getLetterGrade);
assert.deepStrictEqual(lockedNoLetter, [95, "A"]);

// Not locked and calculation not needed: stored percent and letter are used unchanged.
const unlocked = evaluate(() => false, [{ps_locked: false, overall_letter: "B", overall_percent: 85}], 0, 95, getLetterGrade);
assert.deepStrictEqual(unlocked, [85, "B"]);

console.log("overview_letter_locked: all checks passed");
