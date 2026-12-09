(() => {
  // TODO: VAIHDA NÄMÄ!!!
  const kokeidenNimet = [
    "Välisarja MAOL-matematiikkakilpailun alkukilpailu ti 27.10.2026",
    "Mellanserien i MAOLs matematiktävling ti 27.10.2026",
    "High School Mathematics Competition First Round, Intermediate Level 27.10.2026"
  ];

  const normalisoi = teksti =>
    (teksti ?? "")
      .normalize("NFC")
      .replace(/\s+/gu, " ")
      .trim();

  const sallitutNimet = new Set(
    kokeidenNimet.map(normalisoi)
  );

  const rivinKoenimi = rivi =>
    [...rivi.cells]
      .map(solu =>
        normalisoi(solu.innerText ?? solu.textContent)
      )
      .find(nimi => sallitutNimet.has(nimi));

  const polku =
    /^\/school\/grading\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

  // Tyhjennetään mahdollinen aiemman ajon tulos.
  globalThis.abittiUuidt = [];
  globalThis.abittiUuidRivit = [];

  if (location.origin !== "https://oma.abitti.fi") {
    throw new Error(
      "Avaa ensin Oma Abitin Koesuoritukset-sivu."
    );
  }

  if (!document.querySelector("#held-exams")) {
    throw new Error(
      "Koesuoritukset-taulukkoa #held-exams ei löytynyt."
    );
  }

  const rivit = [
    ...document.querySelectorAll("#held-exams > tbody > tr")
  ];

  // Hyväksytään vain rivit, joiden koenimi täsmää kokonaan.
  const osumat = rivit.filter(
    rivi => rivinKoenimi(rivi) !== undefined
  );

  if (!osumat.length) {
    throw new Error(
      "Yhtäkään kolmesta koenimestä vastaavaa riviä ei löytynyt. " +
      "Tarkista nimet ja sivutus. Jos nimisolussa on myös muita " +
      "tekstejä, nimikentälle tarvitaan oma valitsin."
    );
  }

  const tulokset = osumat.map(rivi => {
    const linkit = [...rivi.querySelectorAll("a[href]")]
      .filter(linkki => linkki.closest("tr") === rivi)
      .map(linkki =>
        new URL(linkki.getAttribute("href"), location.href)
      )
      .filter(url =>
        url.origin === location.origin &&
        polku.test(url.pathname)
      );

    const rivinUuidt = [...new Set(
      linkit.map(url =>
        polku.exec(url.pathname)[1].toLowerCase()
      )
    )];

    if (rivinUuidt.length !== 1) {
      throw new Error(
        `Koerivillä ${rivit.indexOf(rivi) + 1} löytyi ` +
        `${rivinUuidt.length} eri grading-UUID:tä. ` +
        "Rivin linkkirakenne pitää tarkistaa."
      );
    }

    return {
      taulukonRivi: rivit.indexOf(rivi) + 1,
      kokeenNimi: rivinKoenimi(rivi),
      uuid: rivinUuidt[0],
      linkki: linkit[0].href,
      rivinTeksti: normalisoi(
        rivi.innerText ?? rivi.textContent
      )
    };
  });

  // Sama UUID otetaan yhteiseen listaan vain kerran.
  const uuidt = [...new Set(
    tulokset.map(tulos => tulos.uuid)
  )];

  globalThis.abittiUuidt = uuidt;
  globalThis.abittiUuidRivit = tulokset;

  console.table(tulokset);
  console.log(
    `${osumat.length} koeriviä, ${uuidt.length} eri UUID:tä ` +
    "ladatusta taulukosta."
  );
  console.log(JSON.stringify(uuidt, null, 2));

  // Ladataan UUID-lista JSON-tiedostona.
  const blob = new Blob(
    [JSON.stringify(uuidt, null, 2) + "\n"],
    { type: "application/json;charset=utf-8" }
  );

  const latausUrl = URL.createObjectURL(blob);
  const lataus = document.createElement("a");
  lataus.href = latausUrl;
  lataus.download = "abitti-uuidt-2026-10-27.json";

  document.body.append(lataus);
  lataus.click();
  lataus.remove();

  setTimeout(
    () => URL.revokeObjectURL(latausUrl),
    10000
  );

  return uuidt;
})();
