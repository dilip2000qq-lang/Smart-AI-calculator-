/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanNumericString,
  evaluateExpression,
  evaluateFunctionAt,
  formatSciNumber,
  normalizeExpression,
  sampleFunction,
  solveEquation,
  tryFastVoiceParse,
  validateGraphExpression,
} from './mathEngine.ts';

test('Trigonometry across DEG, RAD, GRAD and asymptotes', () => {
  assert.equal(evaluateExpression('sin(0)', 'DEG').formatted, '0');
  assert.equal(evaluateExpression('sin(30)', 'DEG').formatted, '0.5');
  assert.equal(evaluateExpression('sin(90)', 'DEG').formatted, '1');
  assert.equal(evaluateExpression('sin(180)', 'DEG').value, 0);
  assert.equal(evaluateExpression('sin(180)', 'DEG').formatted, '0');
  assert.equal(evaluateExpression('cos(60)', 'DEG').formatted, '0.5');
  assert.equal(evaluateExpression('cos(90)', 'DEG').value, 0);
  assert.equal(evaluateExpression('cos(90)', 'DEG').formatted, '0');
  assert.equal(evaluateExpression('tan(45)', 'DEG').formatted, '1');
  assert.equal(evaluateExpression('tan(180)', 'DEG').formatted, '0');
  assert.equal(evaluateExpression('csc(30)', 'DEG').formatted, '2');
  assert.equal(evaluateExpression('sec(60)', 'DEG').formatted, '2');
  assert.equal(evaluateExpression('cot(45)', 'DEG').formatted, '1');
  assert.equal(evaluateExpression('cot(90)', 'DEG').formatted, '0');

  // RAD & GRAD modes
  assert.equal(evaluateExpression('sin(pi/6)', 'RAD').formatted, '0.5');
  assert.equal(evaluateExpression('cos(pi/2)', 'RAD').formatted, '0');
  assert.equal(evaluateExpression('sin(100)', 'GRAD').formatted, '1');
  assert.equal(evaluateExpression('cos(100)', 'GRAD').formatted, '0');

  // Asymptote handling
  for (const expr of [
    ['tan(90)', 'DEG'],
    ['tan(270)', 'DEG'],
    ['tan(pi/2)', 'RAD'],
    ['tan(100)', 'GRAD'],
    ['csc(0)', 'DEG'],
    ['csc(180)', 'DEG'],
    ['sec(90)', 'DEG'],
    ['sec(270)', 'DEG'],
    ['cot(0)', 'DEG'],
    ['cot(180)', 'DEG'],
    ['cot(pi)', 'RAD'],
  ] as const) {
    const res = evaluateExpression(expr[0], expr[1]);
    assert.equal(res.ok, false, `Expected asymptote error for ${expr[0]} in ${expr[1]}`);
    assert.match(res.error ?? '', /asymptote/i);
  }
});

test('Inverse trigonometry across DEG, RAD, GRAD and domain boundaries', () => {
  assert.equal(evaluateExpression('asin(0.5)', 'DEG').formatted, '30');
  assert.equal(evaluateExpression('asin(-1)', 'DEG').formatted, '-90');
  assert.equal(evaluateExpression('acos(0.5)', 'DEG').formatted, '60');
  assert.equal(evaluateExpression('acos(0)', 'DEG').formatted, '90');
  assert.equal(evaluateExpression('atan(1)', 'DEG').formatted, '45');
  assert.equal(evaluateExpression('atan2(1, 1)', 'DEG').formatted, '45');
  assert.equal(evaluateExpression('acsc(2)', 'DEG').formatted, '30');
  assert.equal(evaluateExpression('asec(2)', 'DEG').formatted, '60');
  assert.equal(evaluateExpression('acot(1)', 'DEG').formatted, '45');
  assert.equal(evaluateExpression('acot(0)', 'DEG').formatted, '90');

  // RAD & GRAD
  assert.equal(evaluateExpression('atan(1)', 'GRAD').formatted, '50');
  assert.equal(evaluateExpression('acos(0)', 'GRAD').formatted, '100');
  assert.ok(Math.abs((evaluateExpression('asin(1)', 'RAD').value ?? 0) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs((evaluateExpression('atan2(1, 0)', 'RAD').value ?? 0) - Math.PI / 2) < 1e-12);

  // Domain errors
  assert.equal(evaluateExpression('asin(1.5)', 'DEG').error, 'Undefined result');
  assert.equal(evaluateExpression('acos(-2)', 'DEG').error, 'Undefined result');
  assert.equal(evaluateExpression('acsc(0.5)', 'DEG').error, 'Undefined result');
  assert.equal(evaluateExpression('asec(0)', 'DEG').error, 'Undefined result');
});

test('Percentages and modulo separation', () => {
  assert.equal(evaluateExpression('50%', 'DEG').formatted, '0.5');
  assert.equal(evaluateExpression('100 + 20%', 'DEG').formatted, '120');
  assert.equal(evaluateExpression('100 - 20%', 'DEG').formatted, '80');
  assert.equal(evaluateExpression('2 * (100 - 10%)', 'DEG').formatted, '180');
  assert.equal(evaluateExpression('(100 + 20%) * 2', 'DEG').formatted, '240');
  assert.equal(evaluateExpression('100 * 20%', 'DEG').formatted, '20');
  assert.equal(evaluateExpression('200 / 50%', 'DEG').formatted, '400');
  assert.equal(evaluateExpression('50% * 200', 'DEG').formatted, '100');
  assert.equal(evaluateExpression('(50 + 50)%', 'DEG').formatted, '1');
  assert.equal(evaluateExpression('50% + 25%', 'DEG').formatted, '0.75');
  assert.equal(evaluateExpression('10 % 3', 'DEG').formatted, '1');
});

test('Scientific notation parsing and display formatting', () => {
  assert.equal(normalizeExpression('1e5'), '1e5');
  assert.equal(normalizeExpression('1.5e-3'), '1.5e-3');
  assert.equal(normalizeExpression('2E+4'), '2E+4');
  assert.equal(normalizeExpression('1e5x'), '1e5*x');
  assert.equal(normalizeExpression('2(3(4))'), '2*(3*(4))');

  assert.equal(evaluateExpression('1e5', 'DEG').formatted, '100000');
  assert.equal(evaluateExpression('1.5e-3', 'DEG').formatted, '0.0015');
  assert.equal(evaluateExpression('2E+4', 'DEG').formatted, '20000');
  assert.equal(evaluateExpression('2 * 1e5', 'DEG').formatted, '200000');
  assert.equal(evaluateExpression('1e5 + 1e4', 'DEG').formatted, '110000');
  assert.equal(evaluateExpression('1e-12', 'DEG').formatted, '0.000000000001');
  assert.equal(evaluateExpression('1e-14', 'DEG').formatted, '1e-14');
  assert.equal(evaluateExpression('1e20', 'DEG').formatted, '1e+20');
  assert.equal(evaluateExpression('4', 'DEG', 0, false).formatted, '4');
  assert.equal(evaluateExpression('4', 'DEG', 0, true).formatted, '4');
  assert.equal(evaluateExpression('12345', 'DEG', 0, true).formatted, '1.2345e+4');
  assert.equal(evaluateExpression('0.000123', 'DEG', 0, true).formatted, '1.23e-4');
  assert.equal(formatSciNumber(-0, false), '0');
  assert.equal(evaluateExpression('1e309', 'DEG').ok, false);
});

test('Hindi, Hinglish, and English voice parsing', () => {
  const voiceCases: Array<[string, string]> = [
    ['पांच गुणा पांच', '25'],
    ['paanch guna paanch', '25'],
    ['ek sau teis plus do sau terah', '336'],
    ['50 mein 50 jodo', '100'],
    ['100 ka 20 percent', '20'],
    ['पाँच सौ में से दो सौ घटाओ', '300'],
    ['सौ से बीस घटाओ', '80'],
    ['सौ का पचास प्रतिशत', '50'],
    ['एक हज़ार दो सौ पैंतीस प्लस पैंसठ', '1300'],
    ['दो लाख भाग सौ', '2000'],
    ['144 का वर्गमूल', '12'],
    ['27 का घनमूल', '3'],
    ['पांच का वर्ग', '25'],
    ['पांच की घात तीन', '125'],
    ['साइन 30 डिग्री', '0.5'],
    ['कोसाइन 60 डिग्री', '0.5'],
    ['टैन 45 डिग्री', '1'],
    ['सत्तानवे प्लस तीन', '100'],
    ['उन्चास का वर्गमूल', '7'],
    ['अड़तालीस भाग आठ', '6'],
    ['पांच दशमलव पांच गुणा दो', '11'],
    ['100 में 25% जोड़ो', '125'],
    ['100 में 25 प्रतिशत जोड़ो', '125'],
    ['10 plus 20 barabar kitna', '30'],
    ['Add 100 and 200', '300'],
    ['What is the square root of 144?', '12'],
  ];

  for (const [spoken, expectedFormatted] of voiceCases) {
    const parsed = tryFastVoiceParse(spoken);
    assert.ok(parsed, `Expected voice parser to handle: ${spoken}`);
    const evaluated = evaluateExpression(parsed, 'DEG');
    assert.equal(evaluated.ok, true, `Expected evaluation success for "${spoken}" -> "${parsed}"`);
    assert.equal(evaluated.formatted, expectedFormatted, `Unexpected value for "${spoken}"`);
  }

  // Division-by-zero voice command handled locally
  const divZero = tryFastVoiceParse('500 भाग 0');
  assert.equal(divZero, '500 / 0');
  assert.equal(evaluateExpression(divZero!, 'DEG').error, 'Cannot divide by zero');

  // Converter & Graph queries yield null so AI/intent router handles them
  assert.equal(tryFastVoiceParse('convert 10 km to miles'), null);
  assert.equal(tryFastVoiceParse('plot sin(x)'), null);
  assert.equal(cleanNumericString('45.00'), '45');
});

test('Mathematical expressions, functions, errors, and graph sampling', () => {
  assert.equal(evaluateExpression('123 + 213', 'DEG').formatted, '336');
  assert.equal(evaluateExpression('2 + 3 * 4', 'DEG').formatted, '14');
  assert.equal(evaluateExpression('(2 + 3) * (4 - 1)', 'DEG').formatted, '15');
  assert.equal(evaluateExpression('2^3^2', 'DEG').formatted, '512');
  assert.equal(evaluateExpression('-3^2', 'DEG').formatted, '-9');
  assert.equal(evaluateExpression('(-3)^2', 'DEG').formatted, '9');
  assert.equal(evaluateExpression('√144', 'DEG').formatted, '12');
  assert.equal(evaluateExpression('∛27', 'DEG').formatted, '3');
  assert.equal(evaluateExpression('log10(1000)', 'DEG').formatted, '3');
  assert.equal(evaluateExpression('2log10(100)', 'DEG').formatted, '4');
  assert.equal(evaluateExpression('log2(16)', 'DEG').formatted, '4');
  assert.equal(evaluateExpression('ln(e)', 'DEG').formatted, '1');
  assert.equal(evaluateExpression('log(8, 2)', 'DEG').formatted, '3');
  assert.equal(evaluateExpression('factorial(5)', 'DEG').formatted, '120');
  assert.equal(evaluateExpression('nCr(5, 2)', 'DEG').formatted, '10');
  assert.equal(evaluateExpression('nPr(5, 2)', 'DEG').formatted, '20');
  assert.equal(evaluateExpression('nthRoot(27, 3)', 'DEG').formatted, '3');
  assert.equal(evaluateExpression('ANS + 5', 'DEG', 10).formatted, '15');

  // Errors
  assert.equal(evaluateExpression('500 / 0', 'DEG').error, 'Cannot divide by zero');
  assert.equal(evaluateExpression('1 / (2 - 2)', 'DEG').error, 'Cannot divide by zero');
  assert.equal(evaluateExpression('0^(-1)', 'DEG').error, 'Cannot divide by zero');
  assert.equal(evaluateExpression('ln(0)', 'DEG').error, 'Undefined (logarithm of zero)');
  assert.equal(evaluateExpression('()', 'DEG').error, 'Empty brackets () are not valid');
  assert.equal(evaluateExpression('5))', 'DEG').error, 'Unmatched closing parenthesis )');
  assert.equal(evaluateExpression('log(8, 1)', 'DEG').error, 'Undefined result');

  // Graph validation & sampling guards
  assert.equal(sampleFunction('x^2', 10, 10, 200, 'DEG').length, 0);
  assert.equal(sampleFunction('x^2', 10, -10, 200, 'DEG').length, 0);
  assert.equal(sampleFunction('x^2', 0, 10, 200, 'DEG').length, 201);
  assert.equal(evaluateFunctionAt('2x + 1', 4, 'DEG'), 9);
  assert.equal(evaluateFunctionAt('log10(x)', 100, 'DEG'), 2);
  assert.equal(validateGraphExpression('').ok, false);
  assert.equal(validateGraphExpression('sin(x)').ok, true);
});

test('Equation solver computes linear, quadratic, rational, nonlinear, and error cases', () => {
  // Linear equations
  const lin1 = solveEquation('2x + 5 = 15', 'DEG');
  assert.equal(lin1.ok, true);
  assert.equal(lin1.equationType, 'linear');
  assert.deepEqual(lin1.solutions, [5]);
  assert.equal(lin1.summary, 'x = 5');

  const lin2 = solveEquation('3(x - 2) = 2x + 4', 'DEG');
  assert.equal(lin2.ok, true);
  assert.deepEqual(lin2.solutions, [10]);

  const lin3 = solveEquation('x/2 + 3 = 7', 'DEG');
  assert.equal(lin3.ok, true);
  assert.deepEqual(lin3.solutions, [8]);

  const linUpper = solveEquation('2X - 6 = 4', 'DEG');
  assert.equal(linUpper.ok, true);
  assert.deepEqual(linUpper.solutions, [5]);

  // Quadratic equations
  const quad1 = solveEquation('x^2 - 5x + 6 = 0', 'DEG');
  assert.equal(quad1.ok, true);
  assert.equal(quad1.equationType, 'quadratic');
  assert.deepEqual(quad1.solutions, [2, 3]);

  const quadDouble = solveEquation('x^2 - 4x + 4 = 0', 'DEG');
  assert.equal(quadDouble.ok, true);
  assert.deepEqual(quadDouble.solutions, [2]);

  const quadNoReal = solveEquation('x^2 + 1 = 0', 'DEG');
  assert.equal(quadNoReal.ok, true);
  assert.equal(quadNoReal.solutions.length, 0);

  // Identities, contradictions, rational domain guards
  const idRes = solveEquation('2x - 2x = 0', 'DEG');
  assert.equal(idRes.ok, true);
  assert.equal(idRes.equationType, 'identity');

  const contraRes = solveEquation('2x - 2x + 5 = 0', 'DEG');
  assert.equal(contraRes.ok, true);
  assert.equal(contraRes.equationType, 'contradiction');

  const ratRes = solveEquation('(x + 1) / (x - 1) = 2', 'DEG');
  assert.equal(ratRes.ok, true);
  assert.deepEqual(ratRes.solutions, [3]);

  // Nonlinear & transcendental equations
  const sqrtRes = solveEquation('sqrt(x + 3) = 5', 'DEG');
  assert.equal(sqrtRes.ok, true);
  assert.deepEqual(sqrtRes.solutions, [22]);

  const expRes = solveEquation('2^x = 16', 'DEG');
  assert.equal(expRes.ok, true);
  assert.deepEqual(expRes.solutions, [4]);

  const trigRes = solveEquation('sin(x) = 0.5', 'DEG');
  assert.equal(trigRes.ok, true);
  assert.ok(trigRes.solutions.some((r) => Math.abs(r - 30) < 1e-6));
  assert.ok(trigRes.solutions.some((r) => Math.abs(r - 150) < 1e-6));

  // Validation errors
  assert.equal(solveEquation('', 'DEG').ok, false);
  assert.equal(solveEquation('2x + 5', 'DEG').ok, false);
  assert.equal(solveEquation('2x = 5 = 10', 'DEG').ok, false);
  assert.equal(solveEquation('2x =', 'DEG').ok, false);
  assert.equal(solveEquation('2y + 5 = 15', 'DEG').ok, false);
  assert.equal(solveEquation('2(x + 1)) = 6', 'DEG').ok, false);
});

