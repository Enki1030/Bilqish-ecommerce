export const whatsappNumberPattern = '08[0-9]{9,10}';
export const whatsappNumberMessage = 'Nomor WhatsApp harus diawali 08 dan berisi 11–12 digit.';
const whatsappNumberRegex = new RegExp(`^${whatsappNumberPattern}$`);

export function isWhatsAppNumber(value) {
  return typeof value === 'string' && value === value.trim() && whatsappNumberRegex.test(value);
}
