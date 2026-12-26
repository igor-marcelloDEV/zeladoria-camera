// O QR code da central abre o app em "...#ligar=K7QF2MXA". Qualquer outra coisa depois do "#" é ignorada.
export const codigoDoEndereco = hash => (/^#ligar=([0-9A-Z]{8})$/i.exec(String(hash || '')) || ['', ''])[1].toUpperCase();
