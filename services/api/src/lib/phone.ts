export function normalizeEgyptianPhone(input: string): string | null {
  const westernDigits = input.trim()
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0));
  if (!/^[0-9+().\-\s]+$/.test(westernDigits)) return null;

  let digits = westernDigits.replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('20')) digits = `0${digits.slice(2)}`;
  else if (/^1[0125]\d{8}$/.test(digits)) digits = `0${digits}`;

  return /^0(?:1[0125]\d{8}|[2-9]\d{7,9})$/.test(digits) ? digits : null;
}
