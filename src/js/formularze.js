// Wysyła formularz do Workera (worker/index.js) bez przeładowania strony.
// Worker sprawdza pola i odsyła treść błędów; po wysłaniu kartę zastępuje
// podziękowanie z <template id="dzieki"> z wpisanymi danymi.

const form = document.querySelector('.formularz__pola');
const przycisk = form.querySelector('.formularz__wyslij');
const stan = form.querySelector('.formularz__stan');

form.noValidate = true; // komunikaty z Workera zamiast dymków przeglądarki

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  form.querySelectorAll('[aria-invalid]').forEach(usunBlad);
  przycisk.disabled = true;
  stan.textContent = 'Wysyłamy…';

  try {
    const wynik = await fetch(form.action, { method: 'POST', body: new FormData(form) });
    const { blad, bledy = {} } = await wynik.json();
    if (wynik.ok) return podziekuj();

    stan.textContent = blad;
    for (const [nazwa, tresc] of Object.entries(bledy)) pokazBlad(form.querySelector(`[name="${nazwa}"]`), tresc);
    form.querySelector('[aria-invalid]')?.focus();
    if (wynik.status !== 422) window.turnstile?.reset(); // kod antyspamowy jest jednorazowy
  } catch {
    stan.textContent = 'Brak połączenia. Spróbuj ponownie lub zadzwoń do nas.';
  }
  przycisk.disabled = false;
});

form.addEventListener('input', (e) => usunBlad(form.querySelector(`[name="${e.target.name}"]`)));

function pokazBlad(pole, tresc) {
  const blad = document.createElement('span');
  blad.className = 'formularz__blad';
  blad.id = `blad-${pole.name}`;
  blad.textContent = tresc;
  const miejsce = pole.closest('.formularz__pola > *');
  (miejsce.querySelector('span') ?? miejsce).append(blad); // przy zgodzie pod jej tekstem
  pole.setAttribute('aria-invalid', 'true');
  pole.setAttribute('aria-describedby', blad.id);
}

function usunBlad(pole) {
  document.getElementById(`blad-${pole.name}`)?.remove();
  pole.removeAttribute('aria-invalid');
  pole.removeAttribute('aria-describedby');
}

function podziekuj() {
  const karta = form.closest('.formularz__karta');
  const dane = new FormData(form);
  karta.replaceChildren(document.getElementById('dzieki').content);
  for (const dd of karta.querySelectorAll('[data-pole]')) {
    dd.textContent = dane.get(dd.dataset.pole)?.trim();
    if (!dd.textContent) dd.parentElement.remove(); // puste pola pomijamy
  }
  karta.querySelector('.tytul').focus();
}
