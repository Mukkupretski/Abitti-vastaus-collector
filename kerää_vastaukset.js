(async () => {
  if (location.origin !== "https://oma.abitti.fi") {
    throw new Error(
      "Avaa ensin Oma Abitti ja kirjaudu sisään."
    );
  }

  if (globalThis.abittiHaku?.tila === "käynnissä") {
    throw new Error("Edellinen haku on vielä käynnissä.");
  }

  const lahde = globalThis.abittiUuidt;

  if (!Array.isArray(lahde) || !lahde.length) {
    throw new Error(
      "UUID-lista puuttuu. Aja UUID-poiminta ensin " +
      "tai aseta window.abittiUuidt."
    );
  }

  const uuidt = [...new Set(
    lahde.map(uuid => String(uuid).trim().toLowerCase())
  )];

  const uuidMuoto =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  if (uuidt.some(uuid => !uuidMuoto.test(uuid))) {
    throw new Error("UUID-listassa on virheellinen tunniste.");
  }

  const koerivit = Array.isArray(globalThis.abittiUuidRivit)
    ? globalThis.abittiUuidRivit
    : [];

  const haku = {
    aloitettu: new Date().toISOString(),
    tila: "käynnissä",
    uuidt,
    vastaukset: [],
    virheet: [],
    kasittelematta: [...uuidt]
  };

  globalThis.abittiHaku = haku;

  // Tallennus toimii myös, jos vain osa hauista onnistui.
  globalThis.lataaAbittiVastaukset = () => {
    const blob = new Blob(
      [JSON.stringify(haku, null, 2) + "\n"],
      { type: "application/json;charset=utf-8" }
    );

    const url = URL.createObjectURL(blob);
    const linkki = document.createElement("a");
    linkki.href = url;
    linkki.download = "abitti-vastaukset-2026-10-27.json";

    document.body.append(linkki);
    linkki.click();
    linkki.remove();

    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  for (const [i, uuid] of uuidt.entries()) {
    const controller = new AbortController();
    const aikaraja = setTimeout(
      () => controller.abort(),
      60000
    );

    let status = null;

    console.log(
      `[${i + 1}/${uuidt.length}] Haetaan ${uuid}`
    );

    try {
      const vastaus = await fetch(
        `/exam-api/grading/${uuid}/student-answers`,
        {
          method: "GET",
          credentials: "same-origin",
          mode: "same-origin",
          redirect: "error",
          headers: {
            Accept: "application/json"
          },
          signal: controller.signal
        }
      );

      status = vastaus.status;

      if (!vastaus.ok) {
        throw new Error(
          `HTTP ${status} ${vastaus.statusText}`
        );
      }

      const tyyppi =
        vastaus.headers.get("content-type") ?? "";

      if (!tyyppi.toLowerCase().includes("json")) {
        throw new Error(
          "JSONin sijaan saatiin: " +
          (tyyppi || "tuntematon sisältötyyppi")
        );
      }

      const data = await vastaus.json();

      haku.vastaukset.push({
        uuid,
        koerivit: koerivit.filter(
          rivi => String(rivi.uuid).toLowerCase() === uuid
        ),
        data
      });

      console.log(`[${i + 1}/${uuidt.length}] OK`);
    } catch (virhe) {
      const viesti = virhe.name === "AbortError"
        ? "Pyyntö aikakatkaistiin 60 sekunnin jälkeen."
        : virhe.message;

      haku.virheet.push({
        uuid,
        status,
        viesti
      });

      console.error(
        `Haku keskeytyi: ${uuid}: ${viesti}`
      );

      break;
    } finally {
      clearTimeout(aikaraja);
      haku.kasittelematta = uuidt.slice(i + 1);
    }
  }

  haku.tila = haku.virheet.length
    ? "keskeytyi"
    : "valmis";

  haku.lopetettu = new Date().toISOString();

  console.log(
    `Haettu ${haku.vastaukset.length}/${uuidt.length} ` +
    `aineistoa. Tila: ${haku.tila}.`
  );

  if (haku.virheet.length) {
    console.table(haku.virheet);
  }

  console.log(
    "Tallennus koneelle: lataaAbittiVastaukset()"
  );

  return {
    tila: haku.tila,
    haettu: haku.vastaukset.length,
    pyydetty: uuidt.length
  };
})();
