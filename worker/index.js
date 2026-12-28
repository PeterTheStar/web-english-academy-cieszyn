// Obsługa formularzy: sprawdza dane i wysyła zgłoszenie mailem do szkoły.
// Ustawienia (w panelu Cloudflare, nigdy w kodzie):
//   TURNSTILE_SECRET, RESEND_API_KEY — tajne klucze
//   MAIL_DO — adres, na który trafiają zgłoszenia
//   MAIL_OD — nadawca; bez niego adres testowy Resend

const FORMULARZE = {
  zapis: {
    temat: (d) => `Zapis na lekcje próbne: ${d.jezyk} — ${d.imie}`,
    pola: { imie: 'Imię', jezyk: 'Język', telefon: 'Telefon', email: 'E-mail' },
    wymagane: { imie: 'Wpisz imię.', jezyk: 'Wybierz język.' },
  },
  wycena: {
    temat: (d) => `Wycena tłumaczenia: ${d.jezyk_oryginalu} → ${d.jezyk_docelowy} (${d.rodzaj})`,
    pola: {
      imie: 'Imię', jezyk_oryginalu: 'Język oryginału', jezyk_docelowy: 'Tłumaczenie na',
      rodzaj: 'Rodzaj tłumaczenia', telefon: 'Telefon', email: 'E-mail',
    },
    wymagane: {
      jezyk_oryginalu: 'Wpisz język oryginału.', jezyk_docelowy: 'Wpisz język docelowy.',
      rodzaj: 'Wybierz rodzaj tłumaczenia.',
    },
  },
};

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/formularz') return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return odpowiedz(405, { blad: 'Niedozwolona metoda.' });
    if (Number(request.headers.get('Content-Length')) > 32_768) return odpowiedz(413, { blad: 'Zbyt duże zgłoszenie.' });

    const dane = await request.formData().catch(() => null);
    const formularz = dane && Object.hasOwn(FORMULARZE, dane.get('formularz')) && FORMULARZE[dane.get('formularz')];
    if (!formularz) return odpowiedz(400, { blad: 'Nieprawidłowe dane formularza.' });

    const { d, bledy } = sprawdz(formularz, dane);
    if (Object.keys(bledy).length) return odpowiedz(422, { blad: 'Popraw zaznaczone pola.', bledy });

    if (!env.TURNSTILE_SECRET || !env.RESEND_API_KEY || !env.MAIL_DO) {
      console.error('Brak ustawień: TURNSTILE_SECRET, RESEND_API_KEY lub MAIL_DO');
      return odpowiedz(500, { blad: 'Formularz jest chwilowo niedostępny. Zadzwoń do nas.' });
    }
    if (!(await czyCzlowiek(dane.get('cf-turnstile-response'), env))) {
      return odpowiedz(403, { blad: 'Weryfikacja antyspamowa nie powiodła się. Spróbuj ponownie lub zadzwoń do nas.' });
    }
    if (!(await wyslijMail(formularz, d, env))) {
      return odpowiedz(502, { blad: 'Nie udało się wysłać zgłoszenia. Spróbuj ponownie lub zadzwoń do nas.' });
    }
    return odpowiedz(200, { ok: true });
  },
};

function sprawdz(formularz, dane) {
  const pole = (nazwa) => String(dane.get(nazwa) ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, 200);
  const d = {};
  const bledy = {};

  for (const nazwa of Object.keys(formularz.pola)) d[nazwa] = pole(nazwa);
  for (const [nazwa, blad] of Object.entries(formularz.wymagane)) if (!d[nazwa]) bledy[nazwa] = blad;

  if (!d.telefon && !d.email) bledy.telefon = 'Podaj telefon lub e-mail.';
  if (d.telefon) {
    d.telefon = numer(d.telefon);
    if (!d.telefon) bledy.telefon = 'Podaj poprawny numer telefonu.';
  }
  if (d.email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(d.email)) bledy.email = 'Podaj poprawny adres e-mail.';
  if (pole('zgoda') !== 'tak') bledy.zgoda = 'Zgoda jest wymagana.';

  return { d, bledy };
}

// „503 436 153” → „+48503436153”; numer z kierunkowym (+420…, 00420…) zostaje. Błędny → ''.
function numer(tekst) {
  let n = tekst.replace(/[\s().\/-]/g, '').replace(/^00/, '+');
  if (/^[1-9]\d{8}$/.test(n)) n = `+48${n}`;
  if (/^48\d{9}$/.test(n)) n = `+${n}`;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : '';
}

async function czyCzlowiek(token, env) {
  if (!token) return false;
  try {
    const wynik = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: String(token) }),
      signal: AbortSignal.timeout(5000),
    });
    return (await wynik.json()).success === true;
  } catch (e) {
    console.error('Turnstile:', e.message);
    return false;
  }
}

async function wyslijMail(formularz, d, env) {
  const wiersze = Object.entries(formularz.pola).filter(([nazwa]) => d[nazwa]).map(([nazwa, etykieta]) => `${etykieta}: ${d[nazwa]}`);
  try {
    const wynik = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_OD || 'English Academy <onboarding@resend.dev>',
        to: env.MAIL_DO,
        reply_to: d.email || undefined,
        subject: formularz.temat(d),
        text: [...wiersze, '', 'Zgoda na przetwarzanie danych: tak', 'Wysłano z formularza na stronie English Academy.'].join('\n'),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!wynik.ok) console.error('Resend: HTTP', wynik.status);
    return wynik.ok;
  } catch (e) {
    console.error('Resend:', e.message);
    return false;
  }
}

const odpowiedz = (status, tresc) => Response.json(tresc, { status, headers: { 'Cache-Control': 'no-store' } });
