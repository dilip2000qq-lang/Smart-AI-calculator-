export interface UnitDef {
  id: string;
  symbol: string;
  name: string;
  aliases: string[];
  // Conversion to base unit: base = val * factor + offset (for affine units like temp)
  toBase: (val: number) => number;
  fromBase: (base: number) => number;
}

export interface UnitCategory {
  id: string;
  label: string;
  baseUnitId: string;
  units: UnitDef[];
}

function normalizeAliasList(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean)));
}

function linear(id: string, symbol: string, name: string, factor: number, aliases: string[] = []): UnitDef {
  return {
    id,
    symbol,
    name,
    aliases: normalizeAliasList([id, symbol, name, ...aliases]),
    toBase: (v) => v * factor,
    fromBase: (b) => b / factor,
  };
}

export const UNIT_CATEGORIES: UnitCategory[] = [
  {
    id: 'length',
    label: 'Length',
    baseUnitId: 'm',
    units: [
      linear('m', 'm', 'Meter', 1, ['meter', 'meters', 'metre', 'metres']),
      linear('km', 'km', 'Kilometer', 1000, ['kilometer', 'kilometers', 'kilometre', 'kilometres', 'kms', 'klick']),
      linear('cm', 'cm', 'Centimeter', 0.01, ['centimeter', 'centimeters', 'centimetre', 'centimetres', 'cms']),
      linear('mm', 'mm', 'Millimeter', 0.001, ['millimeter', 'millimeters', 'millimetre', 'millimetres', 'mms']),
      linear('um', 'μm', 'Micrometer', 1e-6, ['µm', 'um', 'micrometer', 'micrometers', 'micrometre', 'micrometres', 'micron', 'microns']),
      linear('nm', 'nm', 'Nanometer', 1e-9, ['nanometer', 'nanometers', 'nanometre', 'nanometres']),
      linear('mi', 'mi', 'Mile', 1609.344, ['mile', 'miles']),
      linear('yd', 'yd', 'Yard', 0.9144, ['yard', 'yards', 'yds']),
      linear('ft', 'ft', 'Foot', 0.3048, ['foot', 'feet']),
      linear('in', 'in', 'Inch', 0.0254, ['inch', 'inches']),
      linear('nmi', 'nmi', 'Nautical Mile', 1852, ['nautical mile', 'nautical miles']),
      linear('au', 'AU', 'Astronomical Unit', 1.495978707e11, ['astronomical unit', 'astronomical units']),
      linear('ly', 'ly', 'Light Year', 9.4607304725808e15, ['light year', 'light years', 'light-year', 'light-years']),
    ],
  },
  {
    id: 'mass',
    label: 'Mass',
    baseUnitId: 'kg',
    units: [
      linear('kg', 'kg', 'Kilogram', 1, ['kilogram', 'kilograms', 'kilogramme', 'kilogrammes', 'kgs', 'kilo', 'kilos']),
      linear('g', 'g', 'Gram', 0.001, ['gram', 'grams', 'gramme', 'grammes', 'gm', 'gms']),
      linear('mg', 'mg', 'Milligram', 1e-6, ['milligram', 'milligrams', 'mgs']),
      linear('ug', 'μg', 'Microgram', 1e-9, ['µg', 'ug', 'mcg', 'microgram', 'micrograms']),
      linear('t', 't', 'Metric Ton', 1000, ['tonne', 'tonnes', 'metric ton', 'metric tons', 'metric tonne', 'metric tonnes']),
      linear('lb', 'lb', 'Pound', 0.45359237, ['pound', 'pounds', 'lbs']),
      linear('oz', 'oz', 'Ounce', 0.028349523125, ['ounce', 'ounces']),
      linear('amu', 'u', 'Atomic Mass Unit', 1.6605390666e-27, ['atomic mass units', 'dalton', 'daltons', 'amu', 'da']),
    ],
  },
  {
    id: 'temperature',
    label: 'Temperature',
    baseUnitId: 'C',
    units: [
      {
        id: 'C',
        symbol: '°C',
        name: 'Celsius',
        aliases: ['c', '°c', 'celsius', 'centigrade', 'deg c', 'degree celsius', 'degrees celsius', 'degree centigrade', 'degrees centigrade'],
        toBase: (v) => v,
        fromBase: (b) => b,
      },
      {
        id: 'F',
        symbol: '°F',
        name: 'Fahrenheit',
        aliases: ['f', '°f', 'fahrenheit', 'deg f', 'degree fahrenheit', 'degrees fahrenheit'],
        toBase: (v) => ((v - 32) * 5) / 9,
        fromBase: (b) => (b * 9) / 5 + 32,
      },
      {
        id: 'K',
        symbol: 'K',
        name: 'Kelvin',
        aliases: ['k', 'kelvin', 'kelvins', 'deg k'],
        toBase: (v) => v - 273.15,
        fromBase: (b) => b + 273.15,
      },
      {
        id: 'R',
        symbol: '°R',
        name: 'Rankine',
        aliases: ['r', '°r', 'rankine', 'deg r', 'degree rankine', 'degrees rankine'],
        toBase: (v) => ((v - 491.67) * 5) / 9,
        fromBase: (b) => ((b + 273.15) * 9) / 5,
      },
    ],
  },
  {
    id: 'velocity',
    label: 'Velocity',
    baseUnitId: 'mps',
    units: [
      linear('mps', 'm/s', 'Meters per second', 1, ['meters per second', 'meter per second', 'metres per second', 'metre per second', 'm/s']),
      linear('kmh', 'km/h', 'Kilometers per hour', 1 / 3.6, ['kph', 'kmph', 'km/h', 'km/hr', 'kilometers per hour', 'kilometer per hour', 'kilometres per hour', 'kilometre per hour']),
      linear('mph', 'mph', 'Miles per hour', 0.44704, ['mph', 'mi/h', 'miles per hour', 'mile per hour']),
      linear('kn', 'kn', 'Knot', 1852 / 3600, ['knot', 'knots', 'kt', 'kts']),
      linear('fps', 'ft/s', 'Feet per second', 0.3048, ['feet per second', 'foot per second', 'ft/s', 'ft/sec']),
      linear('mach', 'Ma', 'Mach (ISA Sea Level)', 340.29, ['mach']),
      linear('c', 'c', 'Speed of Light', 299792458, ['speed of light']),
    ],
  },
  {
    id: 'time',
    label: 'Time',
    baseUnitId: 's',
    units: [
      linear('s', 's', 'Second', 1, ['second', 'seconds', 'sec', 'secs']),
      linear('ms', 'ms', 'Millisecond', 0.001, ['millisecond', 'milliseconds', 'millisec', 'millisecs']),
      linear('us', 'μs', 'Microsecond', 1e-6, ['µs', 'us', 'microsecond', 'microseconds', 'microsec']),
      linear('ns', 'ns', 'Nanosecond', 1e-9, ['nanosecond', 'nanoseconds', 'nanosec']),
      linear('min', 'min', 'Minute', 60, ['minute', 'minutes', 'mins']),
      linear('h', 'h', 'Hour', 3600, ['hour', 'hours', 'hr', 'hrs']),
      linear('d', 'd', 'Day', 86400, ['day', 'days']),
      linear('wk', 'wk', 'Week', 604800, ['week', 'weeks', 'wks']),
      linear('yr', 'yr', 'Julian Year', 31557600, ['year', 'years', 'yrs', 'julian year', 'julian years']),
    ],
  },
  {
    id: 'area',
    label: 'Area',
    baseUnitId: 'm2',
    units: [
      linear('m2', 'm²', 'Square Meter', 1, ['m^2', 'sq m', 'sq meter', 'sq meters', 'square meter', 'square meters', 'square metre', 'square metres', 'sqm']),
      linear('km2', 'km²', 'Square Kilometer', 1e6, ['km^2', 'sq km', 'square kilometer', 'square kilometers', 'square kilometre', 'square kilometres', 'sqkm']),
      linear('cm2', 'cm²', 'Square Centimeter', 1e-4, ['cm^2', 'sq cm', 'square centimeter', 'square centimeters', 'square centimetre', 'square centimetres']),
      linear('ha', 'ha', 'Hectare', 10000, ['hectare', 'hectares']),
      linear('acre', 'ac', 'Acre', 4046.8564224, ['acre', 'acres']),
      linear('ft2', 'ft²', 'Square Foot', 0.09290304, ['ft^2', 'sq ft', 'sq foot', 'sq feet', 'square foot', 'square feet', 'sqft']),
      linear('mi2', 'mi²', 'Square Mile', 2589988.110336, ['mi^2', 'sq mi', 'sq mile', 'sq miles', 'square mile', 'square miles']),
    ],
  },
  {
    id: 'volume',
    label: 'Volume',
    baseUnitId: 'L',
    units: [
      linear('L', 'L', 'Liter', 1, ['liter', 'liters', 'litre', 'litres']),
      linear('mL', 'mL', 'Milliliter', 0.001, ['milliliter', 'milliliters', 'millilitre', 'millilitres', 'cc', 'cm3', 'cm³', 'cubic centimeter', 'cubic centimeters']),
      linear('m3', 'm³', 'Cubic Meter', 1000, ['m^3', 'cubic meter', 'cubic meters', 'cubic metre', 'cubic metres']),
      linear('gal', 'gal', 'US Gallon', 3.785411784, ['gallon', 'gallons', 'us gallon', 'us gallons']),
      linear('qt', 'qt', 'US Quart', 0.946352946, ['quart', 'quarts', 'us quart', 'us quarts']),
      linear('pt', 'pt', 'US Pint', 0.473176473, ['pint', 'pints', 'us pint', 'us pints']),
      linear('floz', 'fl oz', 'US Fluid Ounce', 0.0295735295625, ['fl. oz', 'fl oz', 'floz', 'fluid ounce', 'fluid ounces', 'us fluid ounce', 'us fluid ounces']),
    ],
  },
  {
    id: 'energy',
    label: 'Energy',
    baseUnitId: 'J',
    units: [
      linear('J', 'J', 'Joule', 1, ['joule', 'joules']),
      linear('kJ', 'kJ', 'Kilojoule', 1000, ['kilojoule', 'kilojoules']),
      linear('MJ', 'MJ', 'Megajoule', 1e6, ['megajoule', 'megajoules']),
      linear('cal', 'cal', 'Calorie', 4.184, ['calorie', 'calories']),
      linear('kcal', 'kcal', 'Kilocalorie', 4184, ['kilocalorie', 'kilocalories']),
      linear('Wh', 'Wh', 'Watt-hour', 3600, ['watt hour', 'watt hours', 'watt-hour', 'watt-hours']),
      linear('kWh', 'kWh', 'Kilowatt-hour', 3.6e6, ['kilowatt hour', 'kilowatt hours', 'kilowatt-hour', 'kilowatt-hours']),
      linear('eV', 'eV', 'Electronvolt', 1.602176634e-19, ['electronvolt', 'electronvolts', 'electron volt', 'electron volts']),
      linear('BTU', 'BTU', 'British Thermal Unit', 1055.05585262, ['btu', 'btus', 'british thermal units']),
    ],
  },
  {
    id: 'power',
    label: 'Power',
    baseUnitId: 'W',
    units: [
      linear('W', 'W', 'Watt', 1, ['watt', 'watts']),
      linear('kW', 'kW', 'Kilowatt', 1000, ['kilowatt', 'kilowatts']),
      linear('MW', 'MW', 'Megawatt', 1e6, ['megawatt', 'megawatts']),
      linear('hp', 'hp', 'Mechanical Horsepower', 745.699871582, ['horsepower', 'mechanical horsepower']),
      linear('btuh', 'BTU/h', 'BTU per hour', 0.29307107, ['btu per hour', 'btu/hr', 'btus per hour']),
    ],
  },
  {
    id: 'pressure',
    label: 'Pressure',
    baseUnitId: 'Pa',
    units: [
      linear('Pa', 'Pa', 'Pascal', 1, ['pascal', 'pascals']),
      linear('kPa', 'kPa', 'Kilopascal', 1000, ['kilopascal', 'kilopascals']),
      linear('MPa', 'MPa', 'Megapascal', 1e6, ['megapascal', 'megapascals']),
      linear('bar', 'bar', 'Bar', 1e5, ['bar', 'bars']),
      linear('atm', 'atm', 'Standard Atmosphere', 101325, ['atmosphere', 'atmospheres', 'standard atmospheres']),
      linear('psi', 'psi', 'Pounds per sq. inch', 6894.75729317, ['psi', 'pounds per square inch', 'pound per square inch', 'pounds per sq inch']),
      linear('mmHg', 'mmHg', 'Millimeters of Mercury', 133.322387415, ['torr', 'torrs', 'mmhg', 'millimeter of mercury', 'millimeters of mercury']),
    ],
  },
  {
    id: 'data',
    label: 'Data',
    baseUnitId: 'B',
    units: [
      linear('bit', 'bit', 'Bit', 0.125, ['bit', 'bits']),
      linear('B', 'B', 'Byte', 1, ['byte', 'bytes']),
      linear('KB', 'KB', 'Kilobyte (SI)', 1e3, ['kilobyte', 'kilobytes']),
      linear('MB', 'MB', 'Megabyte (SI)', 1e6, ['megabyte', 'megabytes']),
      linear('GB', 'GB', 'Gigabyte (SI)', 1e9, ['gigabyte', 'gigabytes']),
      linear('TB', 'TB', 'Terabyte (SI)', 1e12, ['terabyte', 'terabytes']),
      linear('KiB', 'KiB', 'Kibibyte', 1024, ['kibibyte', 'kibibytes']),
      linear('MiB', 'MiB', 'Mebibyte', 1048576, ['mebibyte', 'mebibytes']),
      linear('GiB', 'GiB', 'Gibibyte', 1073741824, ['gibibyte', 'gibibytes']),
    ],
  },
  {
    id: 'angle',
    label: 'Angle',
    baseUnitId: 'deg',
    units: [
      linear('deg', '°', 'Degree', 1, ['degree', 'degrees', 'deg', 'degs']),
      linear('rad', 'rad', 'Radian', 180 / Math.PI, ['radian', 'radians', 'rads']),
      linear('grad', 'grad', 'Gradian', 0.9, ['gradian', 'gradians', 'grads', 'gon', 'gons']),
      linear('arcmin', '′', 'Arcminute', 1 / 60, ['arcminute', 'arcminutes', 'arcmin']),
      linear('arcsec', '″', 'Arcsecond', 1 / 3600, ['arcsecond', 'arcseconds', 'arcsec']),
      linear('rev', 'rev', 'Revolution', 360, ['revolution', 'revolutions', 'revs', 'turn', 'turns']),
    ],
  },
  {
    id: 'frequency',
    label: 'Frequency',
    baseUnitId: 'Hz',
    units: [
      linear('Hz', 'Hz', 'Hertz', 1, ['hertz']),
      linear('kHz', 'kHz', 'Kilohertz', 1e3, ['kilohertz']),
      linear('MHz', 'MHz', 'Megahertz', 1e6, ['megahertz']),
      linear('GHz', 'GHz', 'Gigahertz', 1e9, ['gigahertz']),
      linear('rpm', 'rpm', 'Revolutions / min', 1 / 60, ['rpm', 'revolutions per minute', 'revolution per minute', 'rev/min']),
    ],
  },
];

export function convertUnitValue(
  categoryId: string,
  fromUnitId: string,
  toUnitId: string,
  value: number
): number {
  if (!Number.isFinite(value)) return Number.NaN;
  const cat = UNIT_CATEGORIES.find((c) => c.id === categoryId);
  if (!cat) return Number.NaN;
  const from = cat.units.find((u) => u.id === fromUnitId);
  const to = cat.units.find((u) => u.id === toUnitId);
  if (!from || !to) return Number.NaN;
  if (from.id === to.id) return value;
  const baseVal = from.toBase(value);
  return to.fromBase(baseVal);
}

export function formatConvertedNumber(num: number): string {
  if (!Number.isFinite(num)) return '—';
  if (num === 0) return '0';
  const abs = Math.abs(num);
  if (abs >= 1e10 || abs < 1e-6) {
    return num.toExponential(6).replace(/\.?0+e/, 'e');
  }
  return Number(num.toPrecision(10)).toString();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeUnitQuery(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ');
}

export function findUnitMatch(
  query: string,
  preferredCategory?: string
): { categoryId: string; unitId: string } | null {
  const raw = query.trim();
  if (!raw) return null;
  const q = normalizeUnitQuery(raw);
  if (!q) return null;

  const preferred = preferredCategory
    ? UNIT_CATEGORIES.filter((c) => c.id.toLowerCase() === preferredCategory.toLowerCase())
    : [];
  const remaining = preferredCategory
    ? UNIT_CATEGORIES.filter((c) => c.id.toLowerCase() !== preferredCategory.toLowerCase())
    : UNIT_CATEGORIES;

  const matchExactInCategories = (cats: UnitCategory[]) => {
    // 1. Exact case-sensitive match on unit id or symbol (e.g. 'C' -> Celsius vs 'c' -> Speed of Light)
    for (const cat of cats) {
      for (const u of cat.units) {
        if (u.id === raw || u.symbol === raw) {
          return { categoryId: cat.id, unitId: u.id };
        }
      }
    }

    // 2. Exact case-insensitive match on id, symbol, name, or alias
    for (const cat of cats) {
      for (const u of cat.units) {
        if (u.aliases.some((a) => normalizeUnitQuery(a) === q)) {
          return { categoryId: cat.id, unitId: u.id };
        }
      }
    }
    return null;
  };

  if (preferred.length > 0) {
    const preferredMatch = matchExactInCategories(preferred);
    if (preferredMatch) return preferredMatch;
  }

  const remainingMatch = matchExactInCategories(remaining);
  if (remainingMatch) return remainingMatch;

  const categories = [...preferred, ...remaining];

  // 3. Safe boundary-aware partial match only for multi-character queries without compound modifiers
  const hasCompoundModifier = /\b(?:square|sq|cubic|cu|per)\b|[²³^/]/.test(q);
  if (q.length >= 3 && !hasCompoundModifier) {
    for (const cat of categories) {
      for (const u of cat.units) {
        for (const rawAlias of u.aliases) {
          const alias = normalizeUnitQuery(rawAlias);
          if (alias.length < 3) continue;
          const wordPattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(alias)}(?:$|[^a-z0-9])`);
          if (wordPattern.test(q) || (q.length >= 4 && alias.startsWith(q))) {
            return { categoryId: cat.id, unitId: u.id };
          }
        }
      }
    }
  }

  return null;
}
