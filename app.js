// ==========================================================
// Tassula ry – app.js
// Sivuston ainoa JavaScript-tiedosto (E3: yksi tiedosto, defer).
// Eläimet ja yhdistyksen tiedot tulevat kurssin rajapinnasta (E4).
//
// Järjestys:
// 1. Asetukset
// 2. Rajapinta: osoitteet, fetch, virheet ja 429
// 3. Datasta tekstiksi
// 4. Eläinkortit
// 5. Yhdistyksen tiedot (/customer): aukioloajat ja osoite
// 6. Etusivu: kolme pisimpään odottanutta eläintä
// 7. Eläinsivu: lataus, Näytä lisää, suodatin, järjestys ja tilarivi
// 8. Yhteystiedot: adoptiokysely, tarkistus ja tallennus selaimeen
//
// Jokainen osa tarkistaa ensin, onko sen elementti tällä sivulla.
// Jos ei ole, osa ei tee mitään.
// ==========================================================

'use strict';


// ---------- 1. Asetukset ----------

const API = 'https://vectorsigma.org/briefer/api/v1';
const CUSTOMER = 5;      // Tassula ry, toimeksiannon Nº 5
const PAGE_SIZE = 6;     // montako eläintä eläinsivu hakee kerrallaan


// ---------- 2. Rajapinta ----------

// Rakentaa osoitteen, esim. …/items?customer=5&lang=fi&limit=6.
// URL ja searchParams hoitavat ä:t, välilyönnit ja &-merkit oikein.
function apiUrl(path, params = {}) {
  const url = new URL(API + path);
  url.searchParams.set('customer', CUSTOMER);
  url.searchParams.set('lang', 'fi');
  for (const [name, value] of Object.entries(params)) {
    if (value != null && value !== '') url.searchParams.set(name, value);
  }
  return url;
}

// Lupaus, joka täyttyy ms millisekunnin päästä:  await wait(3000);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// fetch ei epäonnistu 404:stä tai 500:sta, vain verkkovirheestä.
// Siksi res.ok tarkistetaan itse. Huono vastaus heitetään virheenä,
// jossa on tilakoodi ja Retry-After-otsakkeen sekunnit.
async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status}`);
    error.status = res.status;
    error.retryAfter = Number(res.headers.get('Retry-After')) || 3;
    throw error;
  }
  return res.json();
}

// Kuten getJSON, mutta 429 Too Many Requests -vastauksen jälkeen odottaa
// Retry-After-sekunnit ja yrittää uudelleen. Enintään 3 yritystä, sitten virhe.
// onWait(sekunnit) antaa sivun kertoa odotuksesta.
async function getWithRetry(url, { tries = 3, onWait = () => {} } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await getJSON(url);
    } catch (error) {
      if (error.status !== 429 || attempt === tries) throw error;
      onWait(error.retryAfter);
      await wait(error.retryAfter * 1000);
    }
  }
}

// Hakee kaikki eläimet seuraamalla nextiä, kunnes se on null.
// Etusivu ja lomakkeen eläinvalikko tarvitsevat koko listan.
async function getAllAnimals(options) {
  const all = [];
  let cursor = null;
  for (let page = 0; page < 20; page++) {   // varmuusraja, ettei silmukka jää pyörimään
    const data = await getWithRetry(apiUrl('/items', { limit: 50, cursor }), options);
    all.push(...(data.items ?? []));
    cursor = data.next ?? null;
    if (!cursor) break;
  }
  return all;
}


// ---------- 3. Datasta tekstiksi ----------
// Rajapinnan kentät voivat olla null. Puuttuva tieto jätetään pois,
// jotta sivulla ei koskaan lue "null" tai "undefined".

// Luo elementin ja asettaa sille tekstin ja luokan.
// textContent on turvallinen: rajapinnan tekstiä ei koskaan tulkita HTML:nä.
function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

// Adoptoituja ei näytetä listoilla eikä lomakkeen valikossa.
function isAvailable(animal) {
  return animal.adopted !== true;
}

const speciesNames = { cat: 'kissa', dog: 'koira', other: 'eläin' };
const sexNames = { female: 'naaras', male: 'uros' };

function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

// 'marsu' → 'Marsu'. Jos kind puuttuu, käytetään lajia.
function kindText(animal) {
  return capitalize(animal.kind ?? speciesNames[animal.species] ?? 'eläin');
}

// 0 → 'alle vuoden', 1 → '1 vuosi', 6 → '6 vuotta', null → ''
function ageText(years) {
  if (years == null) return '';
  if (years === 0) return 'alle vuoden';
  if (years === 1) return '1 vuosi';
  return `${years} vuotta`;
}

// "Marsu · naaras"
function speciesLine(animal) {
  return [kindText(animal), sexNames[animal.sex]].filter(Boolean).join(' · ');
}

// "Ikä: 6 vuotta · Väri: musta"
function factsText(animal) {
  const age = ageText(animal.age_years);
  return [
    age && `Ikä: ${age}`,
    animal.colour && `Väri: ${animal.colour}`,
  ].filter(Boolean).join(' · ');
}

// ['rauhallinen', 'leikkisä'] → 'rauhallinen, leikkisä'. Tyhjä tai null → ''.
function traitsText(traits) {
  return (traits ?? []).filter(Boolean).join(', ');
}

// Kuukaudet muodossa "elokuussa", jotta lause on oikeaa suomea.
const monthsIn = [
  'tammikuussa', 'helmikuussa', 'maaliskuussa', 'huhtikuussa',
  'toukokuussa', 'kesäkuussa', 'heinäkuussa', 'elokuussa',
  'syyskuussa', 'lokakuussa', 'marraskuussa', 'joulukuussa',
];

// '2026-08-25' → 'Saapui Tassulaan elokuussa 2026'. null → ''.
function arrivedText(date) {
  if (!date) return '';
  const [year, month] = date.split('-');
  const monthText = monthsIn[Number(month) - 1];
  return monthText ? `Saapui Tassulaan ${monthText} ${year}` : '';
}

// { days: 'ke ja la', open: '12:00', close: '16:00', note: '…' }
// → 'ke ja la 12.00–16.00 (vierailut sopimuksen mukaan)'
function hoursText(entry) {
  const time = entry.open && entry.close
    ? `${entry.open.replace(':', '.')}–${entry.close.replace(':', '.')}`
    : '';
  const main = [entry.days, time].filter(Boolean).join(' ');
  if (!main) return entry.note ?? '';
  return entry.note ? `${main} (${entry.note})` : main;
}

// Järjestysvaihtoehdot. compare kertoo sort()-metodille, kumpi tulee ensin.
// Eläin, jonka tulopäivä puuttuu, menee loppuun.
const sortOptions = {
  waiting: {
    label: 'pisimpään odottaneet ensin',
    compare: (a, b) => (a.arrived ?? '9999').localeCompare(b.arrived ?? '9999'),
  },
  name: {
    label: 'nimen mukaan (A–Ö)',
    compare: (a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'fi'),
  },
};


// ---------- 4. Eläinkortit ----------

// Yksi kortti yhdestä eläimestä. heading on 'h2' tai 'h3',
// jotta otsikkotasot pysyvät järjestyksessä.
function makeCard(animal, heading) {
  const card = make('article', '', 'animal-card');
  const name = animal.name ?? 'Nimi kerrotaan pian';

  // Ei kuvaa → ei <img>:tä lainkaan. Jos kuva ei lataudu, se poistetaan,
  // ettei sivulle jää rikkinäisen kuvan merkkiä.
  if (animal.image) {
    const img = make('img');
    img.addEventListener('error', () => img.remove());
    img.alt = `${name}, ${kindText(animal).toLowerCase()}`;
    img.width = 480;
    img.height = 360;
    img.loading = 'lazy';
    img.src = animal.image;
    card.append(img);
  }

  const body = make('div', '', 'card-body');
  body.append(make('p', speciesLine(animal), 'species'), make(heading, name));

  if (animal.story) body.append(make('p', animal.story, 'story'));

  const facts = factsText(animal);
  if (facts) body.append(make('p', facts, 'facts'));

  const traits = traitsText(animal.traits);
  if (traits) body.append(make('p', `Luonne: ${traits}`, 'traits'));

  const arrived = arrivedText(animal.arrived);
  if (arrived) body.append(make('p', arrived, 'arrived'));

  if (animal.id) {
    const link = make('a', animal.name ? `Kysy eläimestä: ${animal.name} →` : 'Kysy tästä eläimestä →', 'text-link');
    link.href = `contact.html?animal=${encodeURIComponent(animal.id)}`;
    body.append(link);
  }

  card.append(body);
  return card;
}


// ---------- 5. Yhdistyksen tiedot (/customer) ----------
// Eläin- ja yhteystietosivulla: tutustumiskäyntien ajat, osoite ja yhteyshenkilö.

async function setupVisitInfo() {
  const hoursList = document.querySelector('#hours-list');
  if (!hoursList) return;

  const address = document.querySelector('#address');
  const person = document.querySelector('#contact-person');   // vain yhteystietosivulla

  hoursList.replaceChildren(make('li', 'Ladataan aukioloaikoja…'));
  try {
    const info = await getWithRetry(apiUrl('/customer'));
    const rows = (info.hours ?? []).map(hoursText).filter(Boolean);
    hoursList.replaceChildren(
      ...(rows.length > 0
        ? rows.map((text) => make('li', text))
        : [make('li', 'Tutustumiskäynneistä sovitaan erikseen.')]),
    );
    address.textContent = info.address ? `Osoite: ${info.address}` : '';
    if (person) person.textContent = info.contact ? `Yhteyshenkilö: ${info.contact}` : '';
  } catch (error) {
    console.error(error);
    hoursList.replaceChildren(make('li', 'Aukioloaikoja ei juuri nyt saatu ladattua. Kysy tutustumiskäynnistä adoptiokyselyllä.'));
    address.textContent = '';
  }
}


// ---------- 6. Etusivu ----------

async function setupPreview() {
  const preview = document.querySelector('#animal-preview');
  if (!preview) return;

  const message = document.querySelector('#preview-message');
  message.textContent = 'Ladataan eläimiä…';
  message.hidden = false;
  preview.setAttribute('aria-busy', 'true');

  try {
    const firstThree = (await getAllAnimals())
      .filter(isAvailable)
      .sort(sortOptions.waiting.compare)
      .slice(0, 3);
    preview.replaceChildren(...firstThree.map((animal) => makeCard(animal, 'h3')));
    if (firstThree.length === 0) {
      message.textContent = 'Tassulassa ei ole juuri nyt kotia odottavia eläimiä.';
    } else {
      message.hidden = true;
    }
  } catch (error) {
    console.error(error);
    message.textContent = 'Eläimiä ei voitu ladata juuri nyt. Yritä hetken kuluttua uudelleen tai katso Eläimet-sivua.';
  } finally {
    preview.removeAttribute('aria-busy');
  }
}


// ---------- 7. Eläinsivu ----------

function setupListing() {
  const list = document.querySelector('#animal-list');
  if (!list) return;

  const filters = document.querySelector('#filters');
  const sortBox = document.querySelector('#sort');
  const sortMenu = document.querySelector('#sort-menu');
  const sortLabel = document.querySelector('#sort-label');
  const status = document.querySelector('#result-count');
  const emptyState = document.querySelector('#empty-state');
  const moreButton = document.querySelector('#more');
  const retryButton = document.querySelector('#retry');

  let loaded = [];        // kaikki tähän mennessä ladatut eläimet
  let next = null;        // rajapinnan kirjanmerkki seuraavalle sivulle (cursor)
  let sortBy = 'waiting';
  let lastAppend = false; // mitä Yritä uudelleen -painike toistaa

  // Tilarivillä on role="status": ruudunlukija lukee jokaisen muutoksen.
  function showStatus(text, { error = false } = {}) {
    status.textContent = text;
    status.classList.toggle('is-error', error);
  }

  // Piirrä ladatut eläimet: adoptoidut pois, lajisuodatin, järjestys.
  // Suodatus ja järjestys toimivat ladatulle datalle ilman uutta hakua.
  function render() {
    const species = filters.querySelector('input:checked').value;
    const available = loaded.filter(isAvailable);
    const shown = available
      .filter((animal) => species === 'all' || animal.species === species)
      .sort(sortOptions[sortBy].compare);

    list.replaceChildren(...shown.map((animal) => makeCard(animal, 'h2')));

    if (available.length === 0) {
      emptyState.hidden = true;
      showStatus('Tassulassa ei ole juuri nyt kotia odottavia eläimiä. Tule katsomaan myöhemmin uudelleen.');
      return;
    }
    emptyState.hidden = shown.length > 0;
    const moreText = next ? ' Loput eläimet saat näkyviin Näytä lisää -painikkeella.' : '';
    showStatus(`Näytetään ${shown.length} / ${available.length} kotia odottavaa eläintä, ${sortOptions[sortBy].label}.${moreText}`);
  }

  // Hae eläimet rajapinnasta. append = false: ensimmäinen sivu, append = true: seuraava sivu.
  async function load({ append = false } = {}) {
    lastAppend = append;
    // Painike piilotetaan latauksen ajaksi, jolloin se menettää fokuksen.
    // Muistetaan, oliko fokus siinä, jotta se voidaan palauttaa.
    const focusOnMore = document.activeElement === moreButton;
    moreButton.hidden = true;
    retryButton.hidden = true;
    showStatus(append ? 'Ladataan lisää eläimiä…' : 'Ladataan eläimiä…');
    list.setAttribute('aria-busy', 'true');

    try {
      do {
        const url = apiUrl('/items', { limit: PAGE_SIZE, cursor: append ? next : null });
        const page = await getWithRetry(url, {
          onWait: (seconds) => showStatus(`Palvelimella on kiire. Yritetään uudelleen ${seconds} sekunnin kuluttua…`),
        });
        if (!append) loaded = [];
        loaded.push(...(page.items ?? []));
        next = page.next ?? null;
        append = true;
        // Jos ladatut ovat kaikki adoptoituja, haetaan suoraan seuraava sivu.
      } while (next && !loaded.some(isAvailable));

      render();
      moreButton.hidden = next == null;   // viimeinen sivu: ei Näytä lisää -painiketta

      // Fokus takaisin painikkeeseen, tai listaan, jos painike katosi.
      // Muuten näppäimistön käyttäjä putoaisi sivun alkuun.
      if (focusOnMore && !moreButton.hidden) moreButton.focus();
      else if (focusOnMore) {
        list.tabIndex = -1;
        list.focus();
      }
    } catch (error) {
      console.error(error);
      showStatus(
        error.status === 429
          ? 'Palvelimella on yhä kiire, eikä eläimiä saatu ladattua. Yritä hetken kuluttua uudelleen.'
          : 'Eläimiä ei voitu ladata. Tarkista verkkoyhteys ja yritä uudelleen.',
        { error: true },
      );
      retryButton.hidden = false;
    } finally {
      list.removeAttribute('aria-busy');
    }
  }

  moreButton.addEventListener('click', () => {
    if (next) load({ append: true });   // ei mitään haettavaa, jos next on null
  });
  retryButton.addEventListener('click', () => load({ append: lastAppend }));

  // Lajisuodatin: yksi change-kuuntelija koko ryhmälle.
  filters.addEventListener('change', render);

  // Järjestysvalikko: popover avautuu ja sulkeutuu HTML:n popovertarget-
  // attribuutilla. Tässä kuunnellaan vain valintaa (delegointi).
  sortMenu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-sort]');
    if (!button) return;

    sortBy = button.dataset.sort;
    for (const option of sortMenu.querySelectorAll('[data-sort]')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    sortLabel.textContent = sortOptions[sortBy].label;
    sortMenu.hidePopover();   // sulkee valikon, fokus palaa Järjestys-painikkeeseen
    render();
  });

  // Suodatin ja järjestys näytetään vasta, kun JavaScript toimii.
  filters.hidden = false;
  sortBox.hidden = false;
  load();
}


// ---------- 8. Yhteystiedot: adoptiokysely ----------

// Keskeneräinen kysely tallennetaan selaimen localStorageen tällä nimellä.
const storageKey = 'tassula-adoptiokysely';

// localStorage voi heittää virheen (esim. yksityisessä selaustilassa),
// joten jokainen käsittely on try…catchin sisällä. Lomake toimii silti.
function loadDraft() {
  try {
    return JSON.parse(localStorage.getItem(storageKey));
  } catch {
    return null;
  }
}

function saveDraft(data) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(data));
  } catch {
    // Tallennus ei onnistunut. Kirjoitettu teksti on yhä lomakkeella.
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // Ei tallennettua kyselyä poistettavaksi.
  }
}

// Virheilmoitus yhdelle kentälle. Tyhjä merkkijono = kenttä on kunnossa.
const requiredMessages = {
  name: 'Kirjoita nimesi.',
  email: 'Kirjoita sähköpostiosoitteesi.',
  animal: 'Valitse eläin tai yleinen adoptiokysely.',
  message: 'Kerro kodistasi ja arjestasi vähintään 20 merkillä.',
};

function errorFor(field) {
  const value = field.value.trim();

  if (!value) return requiredMessages[field.id];
  if (field.id === 'email' && field.validity.typeMismatch) {
    return 'Tarkista sähköpostiosoite, esimerkiksi nimi@esimerkki.fi.';
  }
  if (field.id === 'message' && value.length < 20) {
    return 'Kirjoita vähintään 20 merkkiä kodistasi ja arjestasi.';
  }
  if (field.maxLength > 0 && value.length > field.maxLength) {
    return `Lyhennä vastaus enintään ${field.maxLength} merkkiin.`;
  }
  if (field.id === 'animal' && ![...field.options].some((option) => option.value === value)) {
    return 'Valitse listalta kotia odottava eläin tai yleinen kysely.';
  }
  return '';
}

function setupForm() {
  const form = document.querySelector('#adoption-form');
  if (!form) return;

  const select = document.querySelector('#animal');
  const fields = ['name', 'email', 'animal', 'message'].map((id) => document.getElementById(id));
  const errorBox = document.querySelector('#error-summary');
  const errorList = errorBox.querySelector('ul');
  const success = document.querySelector('#success');
  const formStatus = document.querySelector('#form-status');
  const draftStatus = document.querySelector('#draft-status');

  // Selaimen omat virhekuplat pois, mutta vain kun JavaScript on käynnissä.
  // Omat virheilmoitukset kertovat kaikki ongelmat kerralla ja suomeksi.
  form.noValidate = true;

  // Palauta keskeneräinen kysely, jos sellainen on tallennettu.
  // form.elements[name] löytää kentän sen name-attribuutin perusteella.
  const draft = loadDraft();
  if (draft) {
    for (const [name, value] of Object.entries(draft)) {
      const field = form.elements[name];
      if (field && typeof value === 'string') field.value = value;
    }
    draftStatus.textContent = 'Jatkat aiemmin aloittamaasi kyselyä. Tiedot on tallennettu vain tähän selaimeen.';
  }

  // Lomake on HTML:ssä pois käytöstä, kunnes JavaScript on ladattu.
  document.querySelector('#form-fields').disabled = false;

  // Eläinvalikkoon kotia odottavat eläimet rajapinnasta. Kun lista on ladattu,
  // valitaan eläin kortin "Kysy eläimestä" -linkistä (?animal=a5) tai
  // tallennetusta luonnoksesta. Adoptoitua eläintä ei voi enää valita.
  const requested = new URLSearchParams(location.search).get('animal');
  async function fillAnimalOptions() {
    const help = document.querySelector('#animal-help');
    try {
      const animals = (await getAllAnimals())
        .filter((animal) => isAvailable(animal) && animal.id)
        .sort(sortOptions.name.compare);
      for (const animal of animals) {
        const option = make('option', `${animal.name ?? 'Nimi kerrotaan pian'} (${kindText(animal).toLowerCase()})`);
        option.value = animal.id;
        select.append(option);
      }
      const exists = (id) => [...select.options].some((option) => option.value === id);
      if (requested && exists(requested)) select.value = requested;
      else if (select.value === '' && draft?.animal && exists(draft.animal)) select.value = draft.animal;
    } catch (error) {
      console.error(error);
      help.textContent = 'Eläinlistaa ei saatu juuri nyt ladattua. Voit valita yleisen kyselyn ja kertoa viestissä, mistä eläimestä olet kiinnostunut.';
      help.hidden = false;
    }
  }
  fillAnimalOptions();

  // Näytä virhe kentän alla ja merkitse kenttä virheelliseksi.
  // aria-describedby (HTML:ssä) kytkee virhetekstin kenttään ruudunlukijalle.
  function showError(field, message) {
    const hint = document.getElementById(`${field.id}-error`);
    hint.textContent = message;
    hint.hidden = false;
    field.setAttribute('aria-invalid', 'true');
  }

  // Poista kentän virhe, myös virheyhteenvedosta.
  function clearError(field) {
    const hint = document.getElementById(`${field.id}-error`);
    hint.textContent = '';
    hint.hidden = true;
    field.removeAttribute('aria-invalid');
    errorList.querySelector(`a[href="#${field.id}"]`)?.parentElement.remove();
    if (errorList.children.length === 0) errorBox.hidden = true;
  }

  // Valmis-ilmoitus ja yhteenveto pois, kun lomaketta muutetaan.
  function hideReady() {
    success.hidden = true;
    formStatus.textContent = '';
  }

  // Yksi input-kuuntelija koko lomakkeelle (delegointi), kaksi tehtävää:
  // 1) poista virhe heti, kun kenttä on korjattu (uusia virheitä ei näytetä kesken kirjoittamisen)
  // 2) tallenna luonnos selaimeen, ettei kirjoitettu katoa
  form.addEventListener('input', (event) => {
    const field = event.target;
    if (field.getAttribute('aria-invalid') === 'true' && errorFor(field) === '') {
      clearError(field);
    }
    if (!success.hidden) hideReady();

    const data = Object.fromEntries(new FormData(form));
    const hasText = Object.values(data).some((value) => value.trim() !== '');
    if (hasText) saveDraft(data);
    else clearDraft();
  });

  // Tarkista kaikki kentät. Mitään ei lähetetä mihinkään.
  form.addEventListener('submit', (event) => {
    event.preventDefault();   // älä lähetä, älä lataa sivua uudelleen
    hideReady();
    errorList.replaceChildren();

    let firstInvalid = null;
    for (const field of fields) {
      field.value = field.value.trim();
      const message = errorFor(field);
      if (!message) {
        clearError(field);
        continue;
      }
      showError(field, message);
      firstInvalid ??= field;

      // Virheyhteenvedon linkki vie suoraan virheelliseen kenttään.
      const link = make('a', message);
      link.href = `#${field.id}`;
      link.addEventListener('click', (e) => {
        e.preventDefault();
        field.focus();
      });
      const item = make('li');
      item.append(link);
      errorList.append(item);
    }

    if (firstInvalid) {
      errorBox.hidden = false;
      firstInvalid.focus();   // fokus ensimmäiseen virheelliseen kenttään
      return;
    }

    // Kaikki kunnossa: näytä yhteenveto ja kerro tilarivillä, että kysely on valmis.
    // Tilarivillä on role="status", joten ruudunlukija lukee sen ääneen.
    const data = Object.fromEntries(new FormData(form));
    const animalText = select.options[select.selectedIndex].text;
    const summary = document.querySelector('#summary-data');
    summary.replaceChildren(
      make('dt', 'Nimi'), make('dd', data.name),
      make('dt', 'Sähköposti'), make('dd', data.email),
      make('dt', 'Kiinnostava eläin'), make('dd', animalText),
      make('dt', 'Koti ja arki'), make('dd', data.message),
    );
    success.hidden = false;
    formStatus.textContent = `Kiitos, ${data.name}! Adoptiokyselysi on valmis, ja sen yhteenveto on alla. Kyselyä ei ole vielä välitetty Tassulalle.`;
  });

  // Tyhjennä lomake ja selaimeen tallennettu kysely.
  document.querySelector('#clear-form').addEventListener('click', () => {
    clearDraft();
    form.reset();
    for (const field of fields) clearError(field);
    hideReady();
    draftStatus.textContent = 'Lomake tyhjennetty. Tähän selaimeen ei ole enää tallennettu kyselyä.';
    fields[0].focus();
  });
}


// ---------- Käynnistys ----------

setupVisitInfo();
setupPreview();
setupListing();
setupForm();
