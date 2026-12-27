/**
 * Utilitário de contagem de dias úteis jurídicos (CPC) e feriados nacionais brasileiros.
 */

function computeEasterDate(year: number): Date {
  // Algoritmo de Meeus/Jones/Butcher para a Páscoa gregoriana
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = março, 4 = abril
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + days);
  return result;
}

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDate(isoOrDate: string): Date {
  if (!isoOrDate) return new Date();
  // Se vier no formato YYYY-MM-DD ou ISO timestamp, extrai a parte de data no fuso local para evitar salto de 1 dia
  const match = isoOrDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const d = new Date(isoOrDate);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

const holidayCache = new Map<number, Set<string>>();

export function getNationalHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const easter = computeEasterDate(year);
  const carnavalMon = addDays(easter, -48);
  const carnavalTue = addDays(easter, -47);
  const goodFriday = addDays(easter, -2);
  const corpusChristi = addDays(easter, 60);

  const set = new Set<string>([
    `${year}-01-01`, // Confraternização Universal
    `${year}-04-21`, // Tiradentes
    `${year}-05-01`, // Dia do Trabalho
    `${year}-09-07`, // Independência do Brasil
    `${year}-10-12`, // Nossa Senhora Aparecida
    `${year}-11-02`, // Finados
    `${year}-11-15`, // Proclamação da República
    `${year}-11-20`, // Dia da Consciência Negra
    `${year}-12-25`, // Natal
    toDateKey(carnavalMon),
    toDateKey(carnavalTue),
    toDateKey(goodFriday),
    toDateKey(corpusChristi),
  ]);

  holidayCache.set(year, set);
  return set;
}

export function isBusinessDay(date: Date, considerRecessoForense = false): boolean {
  const day = date.getDay();
  if (day === 0 || day === 6) return false; // Sábado ou domingo

  const year = date.getFullYear();
  if (getNationalHolidays(year).has(toDateKey(date))) return false;

  if (considerRecessoForense) {
    // Art. 220 CPC: 20 de dezembro a 20 de janeiro
    const month = date.getMonth() + 1;
    const d = date.getDate();
    if ((month === 12 && d >= 20) || (month === 1 && d <= 20)) {
      return false;
    }
  }

  return true;
}

/**
 * Soma N dias úteis a partir de uma data base (seguindo art. 224 CPC: exclui dia do início, inclui dia do vencimento).
 */
export function addBusinessDays(baseDate: Date, businessDays: number, considerRecessoForense = false): Date {
  let cursor = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  let remaining = Math.max(0, businessDays);

  while (remaining > 0) {
    cursor = addDays(cursor, 1);
    if (isBusinessDay(cursor, considerRecessoForense)) {
      remaining -= 1;
    }
  }
  return cursor;
}

/**
 * Calcula a diferença em dias corridos e dias úteis entre hoje (00:00) e a data alvo (00:00).
 * Valores positivos = futuro; 0 = hoje; negativos = vencido.
 */
export function diffFromToday(targetIso: string): {
  calendarDays: number;
  businessDays: number;
  statusBucket: 'vencido' | 'hoje' | 'proximos7' | 'futuro';
} {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = parseLocalDate(targetIso);

  const msPerDay = 24 * 60 * 60 * 1000;
  const calendarDays = Math.round((target.getTime() - today.getTime()) / msPerDay);

  let businessDays = 0;
  if (calendarDays > 0) {
    let cursor = today;
    for (let i = 0; i < calendarDays; i++) {
      cursor = addDays(cursor, 1);
      if (isBusinessDay(cursor)) businessDays += 1;
    }
  } else if (calendarDays < 0) {
    let cursor = target;
    for (let i = 0; i < Math.abs(calendarDays); i++) {
      cursor = addDays(cursor, 1);
      if (isBusinessDay(cursor)) businessDays -= 1;
    }
  }

  let statusBucket: 'vencido' | 'hoje' | 'proximos7' | 'futuro' = 'futuro';
  if (calendarDays < 0) statusBucket = 'vencido';
  else if (calendarDays === 0) statusBucket = 'hoje';
  else if (calendarDays <= 7) statusBucket = 'proximos7';

  return { calendarDays, businessDays, statusBucket };
}

export function formatWhatsAppUrl(phone: string | null | undefined, message?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const normalized = digits.startsWith('55') ? digits : `55${digits}`;
  const encoded = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${normalized}${encoded}`;
}
