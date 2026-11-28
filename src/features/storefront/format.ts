export function formatMoney(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

export function hexToRgba(hex: string, opacity: number) {
  const normalized = hex.replace("#", "");
  const full =
    normalized.length === 3
      ? normalized
          .split("")
          .map((char) => `${char}${char}`)
          .join("")
      : normalized;

  if (full.length !== 6) return `rgba(17, 24, 39, ${opacity})`;

  const red = Number.parseInt(full.slice(0, 2), 16);
  const green = Number.parseInt(full.slice(2, 4), 16);
  const blue = Number.parseInt(full.slice(4, 6), 16);

  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

export function getContrastTextColor(hex: string) {
  const normalized = hex.replace("#", "");
  const full = normalized.length === 3
    ? normalized.split("").map((char) => `${char}${char}`).join("")
    : normalized;
  if (!/^[0-9a-f]{6}$/i.test(full)) return "#ffffff";

  const red = Number.parseInt(full.slice(0, 2), 16) / 255;
  const green = Number.parseInt(full.slice(2, 4), 16) / 255;
  const blue = Number.parseInt(full.slice(4, 6), 16) / 255;
  const linearize = (value: number) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  const luminance = 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
  if (1.05 / (luminance + 0.05) >= 4.5) return "#ffffff";
  const darkLuminance = 0.2126 * linearize(17 / 255) + 0.7152 * linearize(24 / 255) + 0.0722 * linearize(39 / 255);
  return (luminance + 0.05) / (darkLuminance + 0.05) >= 4.5 ? "#111827" : "#000000";
}

export function getReadableBrandColor(hex: string) {
  return /^#[0-9a-f]{6}$/i.test(hex) && getContrastTextColor(hex) === "#ffffff" ? hex : "#1f2937";
}
