# Filtrovna — Inteligentní třídící systém pro Minecraft Bedrock

## 📋 Přehled

**Filtrovna** je addon pro Minecraft Bedrock Edition, který přidává inteligentní třídící blok s vnitřním měděným golemem a volně pobíhající Mini Copper Golemy. Addon cílí na **Minecraft Bedrock 1.26.60** a využívá Script API `@minecraft/server` 2.11.0.

## ✨ Funkce

### 🗃️ Filtr blok (`filtrovna:filtr`)

- **Čtyři pozice truhel** kolem bloku:
  - **vlevo** — vstupní truhla (volitelná).
  - **za blokem** — filtrační truhla se vzory (nutná).
  - **vpravo** — výstupní truhla pro neshodné předměty (volitelná).
  - **dole** — výstupní truhla pro shodné předměty (volitelná).
- **Filtrační truhla** drží vzory. Když je prázdná, projde všechno do MATCH. Když v ní je předmět, projdou jen stejné typy.
- **Vstup**: pokud vlevo není truhla, blok sám nasává předměty ležící na zemi vlevo. Vstup může být i truhla nebo násypka nad blokem.
- **Výstup**: pokud výstupní truhla chybí, blok předmět vyhodí dolů (MATCH) nebo vpravo (NE). Pokud je truhla plná, blok se zasekne a čeká.
- **Filtry v řadě**: když vpravo není výstupní truhla a stojí tam další filtr, předmět z NE se předá do jeho vnitřního bufferu. Řada filtrů tak může postupně třídit další a další typy.
- **Násypky**: jako vstup, filtrační i výstupní kontejner lze použít násypku. Násypka pod blokem sbírá MATCH, násypka vlevo nebo nad blokem dodává vstup, násypka vpravo sbírá NE.
- **Směrové umístění**: blok se otáčí podle hráče. Vstup je vždy levá strana, filtrační truhla za blokem, MATCH dole a NE vpravo.
- **Pracovní cyklus**: nejdřív krátká kontrola (animace inspect), potom přesun (animace process). Cyklus je záměrně zpomalený, aby byly animace vidět.
- **Stavové LED** na přední straně:

| Stav | Barva | Světlo |
|---|---|---|
| Čeká (Idle) | 🟢 zelená | 8 |
| Kontroluje (Processing) | 🟡 žlutá | 10 |
| Třídí MATCH | 🔵 modrá | 12 |
| Třídí NE | 🟠 oranžová | 12 |
| Drop aktivní | ⚪ bílá | 15 |
| Zaseknutý (Stuck) | 🔴 červená, bliká | 6 |

- **Vzhled**: měděné pouzdro, průhledné přední sklo, spodní zelená žárovka, horní a zadní mřížka, levá strana se žlutým plus a pravá s červeným mínus.
- **Vnitřní golem** je vidět přes sklo, má svítící oči a pomalejší animace podle stavu (idle, inspect, process, stuck).
- **Drží předmět v ruce**: když zrovna kontroluje nebo přesouvá předmět, má ho viditelně v pravé ruce. Předmět se nastavuje přímo do hlavní ruky (`slot.weapon.mainhand`), takže se skutečně vykreslí.
- **Po dokončení práce předmět zmizí**: jakmile je předmět zařazen, vyhozen nebo předán dál, golem ruku vyprázdní.
- **Pohupuje se a přešlapuje**: když nemá co dělat, pohupuje se, otáčí se do stran, přešlapuje a posouvá rukama i nohama.
- **Hýbe se i při třídění**: při kontrole a přesunu se předklání, otáčí a naznačuje práci rukama.
- **Zvuky podle akce**: jiný zvuk při kontrole, jiný při MATCH, jiný při NE, jiný při vyhození a jiný při zaseknutí. Občas se ozve i v klidu.
- **Ztlumené zvuky**: zvuky golemů uvnitř filtru jsou tišší, aby nerušily.
- **Nové zvuky při zařazení**: při MATCH, NE a vyhození se přehrají nové, přímo pro addon vygenerované zvuky.
- **Žádné duplicitní golemy**: při načtení světa se už uvnitř filtru neobjevují další a další golemové; addon počká, než se načte existující golem, a případné duplicity sám uklidí.

### 🤖 Mini Copper Golem (`filtrovna:mini_copper_golem`)

- Stejný model, textury a zvuky jako vanilkový copper golem, zmenšený na 55 %.
- **Dávkový sběr**: maximálně 10 kusů předmětů najednou.
- **Viditelně nese předmět**: dokud něco nese, má předmět v hlavní ruce.
- **Prodleva před odebráním**: mini golem chvíli počká (2–5 s), než si vezme předmět z truhly, a podobnou pauzu má i po vyložení.
- **Víc se hýbe**: v klidu přešlapuje a otáčí se, při chůzi používá vanilla chůzi.
- **Zdroje**:
  - předměty volně ležící na zemi,
  - měděné truhlice (všechny oxidované i navoskované varianty),
  - ender truhlice svého majitele (majitel musí být online do 16 bloků).
- **Doručení**: předměty odnese k nejbližšímu Filtr bloku. Pokud je vlevo vstupní truhla, vloží je do ní; pokud ne, upustí je na vstupní místo vlevo a blok si je nasaje.
- **Rozlišování truhel u filtru**: mini golem ignoruje filtrační, vstupní a výstupní truhly u filtru. Nebude z výstupů nosit stejné předměty zpět do vstupu.
- **Voskování**: pravý klik s pláství (`minecraft:honeycomb`) nastaví majitele a zastaví oxidaci. Vosk se spotřebuje.
- **Čištění**: pravý klik se sekyrou odstraní vosk, případně sníží oxidaci o jeden stupeň.
- **Oxidace**: Copper → Exposed → Weathered → Oxidized; každý stupeň snižuje rychlost o 15 %.

## 📦 Instalace

### Doporučená metoda — `.mcaddon`

1. Stáhněte `Filtrovna.mcaddon`.
2. Otevřete soubor v Minecraftu (na mobilu podržte a zvolte „Otevřít v Minecraftu“).
3. Minecraft naimportuje Behavior Pack i Resource Pack.
4. V nastavení světa aktivujte oba packy.

### Ruční instalace

1. Zkopírujte `BP/` do `development_behavior_packs/FiltrovnaBP/`.
2. Zkopírujte `RP/` do `development_resource_packs/FiltrovnaRP/`.
3. Aktivujte oba packy ve světě.

> Addon je stavěný na stabilní Script API 2.11.0 a nevyžaduje experimentální custom komponenty bloků. Pro jistotu mějte zapnuté **Beta APIs** pouze pokud používáte starší build hry.

## 🎮 Použití

### Crafting recept

```
MCM
SGS
MBM
```

- **M** — Waxed Copper Block (4×)
- **C** — Waxed Copper Grate (1×)
- **S** — Glass (2×)
- **G** — Copper Ingot (1×)
- **B** — Waxed Copper Bulb (1×)

### Ovládání bloku

- **Pravý klik na blok** vypíše stav: jestli vidí filtrační truhlu, kolik je předmětů ve vstupu a výstupech, a jak je otočený golem.
- **Sneak + pravý klik s předmětem v ruce** vloží předmět do vstupní truhly vlevo. Pokud vstupní truhla není, upustí ho na vstupní místo a blok si ho nasaje.
- **Filtrační truhla** musí být přímo za blokem. Do ní dáš vzory. Může to být truhla, barel nebo násypka.
- **Vstupní truhla** je volitelná; bez ní blok sbírá předměty ze země vlevo. Vstup může být i násypka vlevo nebo nad blokem.
- **Výstupní truhly** jsou volitelné; bez nich blok vyhazuje předměty dolů/vpravo. Místo truhly může být násypka.
- **Řada filtrů**: postav filtry vedle sebe stejným směrem. Pravá strana jednoho filtru je levá strana dalšího; NE se předá dál.
- Truhly mohou být normální, pastové, barely, měděné (včetně oxidovaných a navoskovaných variant) i násypky.

### Příkazy `/scriptevent`

```
/scriptevent filtrovna:set <slot_start> <slot_end> <item_id> [amount]
/scriptevent filtrovna:clear <slot_start> <slot_end>
/scriptevent filtrovna:debug
```

Příklady:

```
/scriptevent filtrovna:set 0 0 minecraft:diamond 1
/scriptevent filtrovna:set 0 26 minecraft:diamond 1
/scriptevent filtrovna:clear 0 26
```

Příkazy `set` a `clear` pracují s **filtrační truhlou za blokem**.

Příkaz najde blok, na který se díváte (do 8 bloků), nebo nejbližší Filtr do 16 bloků. Volitelně lze zadat souřadnice:

```
/scriptevent filtrovna:set 100 64 200 0 0 minecraft:diamond 1
```

## 📁 Struktura projektu

```
Filtrovna/
├── BP/
│   ├── manifest.json
│   ├── blocks/filtr.json
│   ├── entities/golem_inside.json
│   ├── entities/mini_copper_golem.json
│   ├── recipes/filtr.json
│   └── scripts/main.js
└── RP/
    ├── manifest.json
    ├── animations/golem_inside.animation.json
    ├── animations/mini_copper_golem.animation.json
    ├── entity/golem_inside.entity.json
    ├── entity/mini_copper_golem.entity.json
    ├── models/blocks/filtr.geo.json
    ├── render_controllers/copper_golem.render.json
    ├── texts/cs_CZ.lang
    ├── texts/en_US.lang
    └── textures/
        ├── blocks/…
        ├── items/filtr_item.png
        ├── item_texture.json
        └── terrain_texture.json
```

## 🔧 Technické údaje

- **Minecraft Bedrock**: 1.26.60 (testováno proti schématům 1.26.60)
- **Script API**: `@minecraft/server` 2.11.0
- **Formát bloku**: `1.26.50`
- **ID bloku**: `filtrovna:filtr`
- **ID entit**: `filtrovna:golem_inside`, `filtrovna:mini_copper_golem`
- **Uložení stavu**: dynamické vlastnosti bloku (`filtrovna:golem_id`, `filtrovna:stuck_ticks`) a entity (`filtrovna:owner`, `filtrovna:carrying`, `filtrovna:next_oxidation`)

## ⚠️ Poznámky

- Filtrační truhla za blokem je nutná. Vstupní a výstupní kontejnery jsou volitelné.
- Když výstupní kontejner chybí, předmět vypadne do prostoru, nebo se předá dalšímu filtru v řadě. Když je plný, blok se zasekne.
- Násypky fungují přímo jako vstupní, filtrační a výstupní kontejnery; není potřeba je obcházet chesty.
- Ender truhlice jsou dostupné pouze tehdy, je-li majitel golema online a do 16 bloků od truhlice; Bedrock Script API neumožňuje bezpečně číst ender inventář konkrétního hráče.
- Při zničení bloku se obsah vnitřního golema vysype do prostoru.

## 📜 Licence

Projekt je volně šiřitelný pro osobní použití. Komerční použití vyžaduje souhlas autora.

---

**Verze**: 1.6.0  
**Autor**: mnaukohutka  
**Datum**: 2026
