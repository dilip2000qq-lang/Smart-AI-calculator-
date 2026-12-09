/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UNIT_CATEGORIES,
  convertUnitValue,
  findUnitMatch,
  formatConvertedNumber,
} from './unitDefinitions.ts';

function assertApprox(actual: number, expected: number, relTol = 1e-9, label = '') {
  const diff = Math.abs(actual - expected);
  const scale = Math.max(1, Math.abs(expected));
  assert.ok(
    diff <= relTol * scale,
    `${label} expected ~${expected}, got ${actual} (diff=${diff})`
  );
}

test('All 13 unit categories exist with valid round-trip conversions', () => {
  assert.equal(UNIT_CATEGORIES.length, 13);

  for (const cat of UNIT_CATEGORIES) {
    assert.ok(cat.units.length >= 4, `Category ${cat.id} has units`);
    const base = cat.units.find((u) => u.id === cat.baseUnitId);
    assert.ok(base, `Category ${cat.id} has baseUnitId ${cat.baseUnitId}`);

    for (const unit of cat.units) {
      // Identity conversion must be exact
      assert.equal(convertUnitValue(cat.id, unit.id, unit.id, 42.5), 42.5);
      // Round-trip via base unit
      const toBase = convertUnitValue(cat.id, unit.id, cat.baseUnitId, 12.34);
      const back = convertUnitValue(cat.id, cat.baseUnitId, unit.id, toBase);
      assertApprox(back, 12.34, 1e-9, `${cat.id}:${unit.id}`);
    }
  }
});

test('Accurate physical conversion formulas across all 13 categories', () => {
  // 1. Length
  assertApprox(convertUnitValue('length', 'km', 'm', 1), 1000);
  assertApprox(convertUnitValue('length', 'mi', 'm', 1), 1609.344);
  assertApprox(convertUnitValue('length', 'ft', 'in', 1), 12);
  assertApprox(convertUnitValue('length', 'nmi', 'm', 1), 1852);

  // 2. Mass
  assertApprox(convertUnitValue('mass', 'kg', 'g', 2.5), 2500);
  assertApprox(convertUnitValue('mass', 'lb', 'oz', 1), 16);
  assertApprox(convertUnitValue('mass', 't', 'kg', 1), 1000);

  // 3. Temperature (affine offsets)
  assertApprox(convertUnitValue('temperature', 'C', 'F', 0), 32);
  assertApprox(convertUnitValue('temperature', 'C', 'F', 100), 212);
  assertApprox(convertUnitValue('temperature', 'C', 'F', -40), -40);
  assertApprox(convertUnitValue('temperature', 'C', 'K', 0), 273.15);
  assertApprox(convertUnitValue('temperature', 'K', 'C', 0), -273.15);
  assertApprox(convertUnitValue('temperature', 'R', 'K', 491.67), 273.15);
  assertApprox(convertUnitValue('temperature', 'R', 'F', 671.67), 212);

  // 4. Velocity
  assertApprox(convertUnitValue('velocity', 'kmh', 'mps', 36), 10);
  assertApprox(convertUnitValue('velocity', 'mph', 'mps', 1), 0.44704);
  assertApprox(convertUnitValue('velocity', 'kn', 'mps', 1), 1852 / 3600);

  // 5. Time
  assertApprox(convertUnitValue('time', 'h', 's', 1), 3600);
  assertApprox(convertUnitValue('time', 'd', 'h', 1), 24);
  assertApprox(convertUnitValue('time', 'wk', 'd', 1), 7);

  // 6. Area
  assertApprox(convertUnitValue('area', 'km2', 'm2', 1), 1e6);
  assertApprox(convertUnitValue('area', 'ha', 'm2', 1), 10000);
  assertApprox(convertUnitValue('area', 'acre', 'ft2', 1), 43560);

  // 7. Volume
  assertApprox(convertUnitValue('volume', 'm3', 'L', 1), 1000);
  assertApprox(convertUnitValue('volume', 'gal', 'qt', 1), 4);
  assertApprox(convertUnitValue('volume', 'gal', 'pt', 1), 8);
  assertApprox(convertUnitValue('volume', 'gal', 'floz', 1), 128);

  // 8. Energy
  assertApprox(convertUnitValue('energy', 'kWh', 'J', 1), 3.6e6);
  assertApprox(convertUnitValue('energy', 'kcal', 'cal', 1), 1000);

  // 9. Power
  assertApprox(convertUnitValue('power', 'kW', 'W', 1), 1000);
  assertApprox(convertUnitValue('power', 'hp', 'W', 1), 745.699871582);

  // 10. Pressure
  assertApprox(convertUnitValue('pressure', 'atm', 'Pa', 1), 101325);
  assertApprox(convertUnitValue('pressure', 'bar', 'kPa', 1), 100);

  // 11. Data
  assertApprox(convertUnitValue('data', 'B', 'bit', 1), 8);
  assertApprox(convertUnitValue('data', 'KiB', 'B', 1), 1024);
  assertApprox(convertUnitValue('data', 'KB', 'B', 1), 1000);

  // 12. Angle
  assertApprox(convertUnitValue('angle', 'rev', 'deg', 1), 360);
  assertApprox(convertUnitValue('angle', 'rad', 'deg', Math.PI), 180);
  assertApprox(convertUnitValue('angle', 'grad', 'deg', 100), 90);
  assertApprox(convertUnitValue('angle', 'deg', 'arcmin', 1), 60);
  assertApprox(convertUnitValue('angle', 'deg', 'arcsec', 1), 3600);

  // 13. Frequency
  assertApprox(convertUnitValue('frequency', 'rpm', 'Hz', 60), 1);
  assertApprox(convertUnitValue('frequency', 'GHz', 'MHz', 1), 1000);
});

test('Invalid category, invalid unit, and non-finite handling', () => {
  assert.ok(Number.isNaN(convertUnitValue('nonexistent', 'm', 'km', 10)));
  assert.ok(Number.isNaN(convertUnitValue('length', 'bogus', 'km', 10)));
  assert.ok(Number.isNaN(convertUnitValue('length', 'm', 'bogus', 10)));
  assert.ok(Number.isNaN(convertUnitValue('length', 'm', 'km', Number.NaN)));
  assert.ok(Number.isNaN(convertUnitValue('length', 'm', 'km', Number.POSITIVE_INFINITY)));

  assert.equal(formatConvertedNumber(Number.NaN), '—');
  assert.equal(formatConvertedNumber(Number.POSITIVE_INFINITY), '—');
  assert.equal(formatConvertedNumber(-0), '0');
  assert.equal(formatConvertedNumber(1000), '1000');
});

test('Unit matching resolves aliases cleanly and rejects ambiguous/invalid strings', () => {
  // Exact & alias matches
  assert.deepEqual(findUnitMatch('kilometres'), { categoryId: 'length', unitId: 'km' });
  assert.deepEqual(findUnitMatch('µm'), { categoryId: 'length', unitId: 'um' });
  assert.deepEqual(findUnitMatch('metric tonnes'), { categoryId: 'mass', unitId: 't' });
  assert.deepEqual(findUnitMatch('degrees fahrenheit'), { categoryId: 'temperature', unitId: 'F' });
  assert.deepEqual(findUnitMatch('deg f'), { categoryId: 'temperature', unitId: 'F' });
  assert.deepEqual(findUnitMatch('kilometres per hour'), { categoryId: 'velocity', unitId: 'kmh' });
  assert.deepEqual(findUnitMatch('sq. ft.'), { categoryId: 'area', unitId: 'ft2' });
  assert.deepEqual(findUnitMatch('fl. oz.'), { categoryId: 'volume', unitId: 'floz' });
  assert.deepEqual(findUnitMatch('watt hours'), { categoryId: 'energy', unitId: 'Wh' });
  assert.deepEqual(findUnitMatch('pounds per square inch'), { categoryId: 'pressure', unitId: 'psi' });
  assert.deepEqual(findUnitMatch('revolutions per minute'), { categoryId: 'frequency', unitId: 'rpm' });

  // Case-sensitive and preferredCategory tie-breaking
  assert.deepEqual(findUnitMatch('C'), { categoryId: 'temperature', unitId: 'C' });
  assert.deepEqual(findUnitMatch('c'), { categoryId: 'velocity', unitId: 'c' });
  assert.deepEqual(findUnitMatch('c', 'temperature'), { categoryId: 'temperature', unitId: 'C' });
  assert.deepEqual(findUnitMatch('in'), { categoryId: 'length', unitId: 'in' });

  // Ambiguous / unsupported / invalid inputs must return null (no false substring hits)
  assert.equal(findUnitMatch(''), null);
  assert.equal(findUnitMatch('...'), null);
  assert.equal(findUnitMatch('invalid'), null);
  assert.equal(findUnitMatch('unknown'), null);
  assert.equal(findUnitMatch('o'), null);
  assert.equal(findUnitMatch('z'), null);
  assert.equal(findUnitMatch('foo'), null);
  assert.equal(findUnitMatch('foobar'), null);
  assert.equal(findUnitMatch('cubic feet'), null);
  assert.equal(findUnitMatch('square inches'), null);
  assert.equal(findUnitMatch('meters per minute'), null);
});
