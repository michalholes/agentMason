# AgentMason

## 0.3.11 – verejný zdrojový balík

Nová inštalácia začína bez projektových profilov. Vytvorte vlastný profil cez Projektové profily → Nový profil. Príklady a testy používajú fiktívne projekty a repozitáre. Existujúce uložené profily, tokeny, agenti a história ostávajú pri aktualizácii v pôvodnom adresári nezmenené. CI workflow nie sú súčasťou balíka. Lokálne jednotkové testy: `npm test`.

## 0.3.10 – premenovanie AgentWatchdog na AgentMason

Zmena názvu rozšírenia a riadiaceho panela. Registrácia, GitHub kontroly, protokol `AW_CONTINUE`, oprávnenia, interné kľúče úložiska a pracovné stavy zostávajú nezmenené. 

## 0.3.9 – automatická reaktivácia už sledovaných agentov

- Pri zastavení z dôvodu `GH_STOP` alebo `ISSUE_CLOSED` zostáva zapnuté read-only sledovanie GitHubu podľa existujúceho intervalu agenta (predvolene približne 30 sekúnd). Po explicitnom mapovanom stave pripravenosti, napr. `ACTIVE` alebo `READY`, a otvorenom Issue, ak je konfigurované, sa monitoring automaticky obnoví. V histórii sa zapíše `AUTO_REOPENED`. Nie je potrebné meniť projektový profil ani voľbu `autoResume`.
- Zachovajú sa ID agenta, počítadlo, posledné odoslanie, konfigurácia, história i rezervované signály. Manuálny Stop/Pause, nejednoznačné odoslanie, limit cyklov, odobratý alebo nikdy nespustený agent sa automaticky nereaktivujú. Stop je dostupný aj pri automaticky zastavenom agentovi a hromadný Stop ruší aj čakanie na reaktiváciu existujúcich agentov. Registrácia nových agentov je naďalej samostatnou funkciou 0.3.8.
- Samotné obnovenie nie je odoslanie. Pred odoslaním platia pôvodné kontroly a vyžaduje sa nový platný `AW_CONTINUE`. Signál pozorovaný pri zastavení sa nepoužije znovu (`SIGNAL_BEFORE_REOPEN`). Pri záznamoch zo staršej verzie alebo zastavení bez spoľahlivej snímky signálu sa prvý nejednoznačný signál po obnovení nepoužije; v takom prípade môže byť potrebný ďalší ručný pokyn. Pri potvrdenej odpovedi bez signálu táto neistota odpadá. Už rezervované signály zostávajú vylúčené. Čakanie na novú odpoveď neznamená reset počítadla.
- Stav WAITING (vrátane odvodenej pripravenosti cez závislosti), neznámy stav, nedostupný GitHub, uzavreté Issue alebo duplicitný aktívny/reaktivovateľný agent nevedú k automatickému obnoveniu. Po obnovení platí pôvodný mechanizmus kontroly rozhrania a časového odstupu. Karta sa neotvára automaticky; bez dostupnej karty sa nič neodosiela.
- Bez nových oprávnení. Existujúce lokálne údaje sa zachovajú pri aktualizácii v pôvodnom adresári rozšírenia. Testy používajú syntetické dáta a simulované Chrome/GitHub rozhrania, nie živý ChatGPT.

## 0.3.8 – automatická registrácia konverzácií

V Projektových profiloch vyberte profil (napr. Example Alpha alebo Example Beta), zapnite „Automaticky pridávať nové konverzácie“ a podľa potreby „Automaticky spustiť monitorovanie“. Uložte profil. Obe nové voľby sú pre existujúce profily predvolene vypnuté; aktualizácia sama nespustí nových agentov.

- Kontrola otvorených kariet využíva existujúci alarm (približne 30 sekúnd, podľa Chrome); funguje aj bez otvoreného panela. Rozpozná jednoznačný identifikátor v názve karty podľa regulárneho výrazu konkrétneho profilu a jeho ID projektu. Nečíta úvodnú správu, nevyžaduje nové oprávnenia a neotvára nové chaty.
- Pri zapnutí oboch volieb sa doteraz nesledovaná otvorená konverzácia pridá a spustí monitoring až po explicitnom stave pripravenosti v JSON podľa mapovania profilu (napr. ACTIVE/READY) a úspešnej kontrole GitHubu vrátane Issue, ak je uvedené. WAITING sa pri automatickom štarte odloží do READY/ACTIVE. Pri zapnutej iba registrácii sa oprávnené balíky vrátane WAITING pridajú zastavené.
- Duplicity rovnakého UUID sa zlúčia, dve rôzne konverzácie s rovnakým balíkom alebo viacznačné profily sa automaticky nevyberajú. Už sledované, manuálne zastavené alebo pozastavené konverzácie sa znovu nespustia. Ručne odobraté konverzácie sú vylúčené z automatickej registrácie; manuálne pridanie ich znovu povolí. Koncový alebo neznámy stav, uzavreté Issue a nedostupný GitHub automatickú registráciu neumožnia.
- Automatické odoslanie naďalej závisí od existujúcej konfigurácie agenta, platného signálu AW_CONTINUE, kontroly GitHubu a pôvodných kontrol odosielania. Mechanizmus odoslania a protokol sa nemenia. Stop všetkých zastaví existujúcich agentov; budúcu automatickú registráciu vypnete v profiloch.
- Testovanie: 76/76 Node testov (60 pôvodných, 16 nových), statická kontrola HTML a JS, byte-for-byte nezmenené core.js, probe.js, github.js, display.js a AGENT_PROTOCOL.md. Reálne Chrome/ChatGPT a živé GitHub API v tejto verzii neboli testované.

## 0.3.7 – názvy konverzácií v paneli

- Hlavný názov riadka je aktuálny názov karty Chrome, priradený podľa identifikátora konkrétnej konverzácie (nie roly ani čísla karty samotného). Pod ním je balík, rola/vlastné označenie a názov jednoznačne priradeného projektového profilu.
- Pri zatvorení karty sa použije posledný známy názov uložený v samostatnej lokálnej cache `watchdogDisplayTitles`, iba pre sledované konverzácie; ak nie je k dispozícii, použije sa identifikátor balíka alebo vlastné označenie. Aktualizácia pri obnovení panela (existujúci interval 10 s).
- Historické udalosti si ponechávajú pôvodné označenie agenta. Žiadna migrácia pracovných stavov, zmena počítadiel, konfigurácie či tokenu. Worker, GitHub klient, signály a logika odosielania sa nemenia. Bez nových oprávnení.

## 0.3.6 – autoritatívny stav koordinátora

- Pri jednoznačne nájdenom balíku má explicitný stav z JSON, mapovaný na READY/ACTIVE alebo zastavenie, prednosť pred odvodzovaním stavu zo závislostí. Uzavreté Issue má naďalej prednosť pred JSON.
- Example Beta: QA-004 v stave READY so závislosťami REVIEW a VERIFIED je pripravený podľa koordinátora. VERIFIED musí byť v mapovaní zastavenia projektového profilu, ak ho projekt používa ako koncový stav.
- Závislosti sa vyhodnocujú iba pri stavoch mapovaných na čakanie. Pravidlá automatického obnovenia WAITING ostávajú rovnaké (voliteľné autoResume, DONE/INTEGRATED). Neznámy stav nie je pripravenosť.
- Kontrola signálu AW_CONTINUE, výziev platformy, potvrdenia odoslania a rezervácie proti duplicite zostáva nezmenená. Konfigurácia a token sa nemigrujú.
- Testy: lokálna stavová logika, simulovaný GitHub a existujúce lokálne DOM makety; živý ChatGPT nebol testovaný.

## 0.3.5 – potvrdenie odoslania

- Po kliknutí sa overí nová používateľská správa bezprostredne za jednoznačne identifikovanou pôvodnou odpoveďou. Jej text musí presne zodpovedať nastavenému pokynu. Identifikátor novej správy nemusí existovať; rola používateľa a identita pôvodnej odpovede sú povinné. Text sa nikam neposiela ani neukladá.
- Pri SEND_UNCERTAIN je k dispozícii explicitné tlačidlo Potvrdiť odoslanie. Použiť len po vizuálnom overení, že správa bola skutočne odoslaná. Započíta cyklus a zaznamená čas používateľského potvrdenia (nie neznámy presný čas odoslania). Neodošle ďalší pokyn a agenta automaticky neobnoví.
- Nejednoznačný výsledok sa nikdy automaticky neopakuje. Kontrola GitHubu, signálu a obmedzení pred odoslaním zostáva nezmenená.
- Živé rozhranie nie je otestované; chýbajúci identifikátor používateľskej správy je jedna možná príčina, nie potvrdený fakt.

## 0.3.4 – slovenské tlačidlo Odoslať

- Podpora označenia `Odoslať` v kontajneri ovládacích prvkov editora podľa dodaného HTML.
- Tlačidlo musí byť viditeľné a povolené samotnou stránkou; žiadne vynútenie odoslania.
- Predchádzajúce rezervácie sa nemenia. Po chybe v 0.3.3 začni novým ručným pokynom, len ak ešte nebol odoslaný a agent môže pokračovať.
- Overené na lokálnych maketách; živá stránka nie je overená.

## 0.3.3 – podpora alternatívnej štruktúry konverzácie

Podpora explicitného označenia roly v nadpise a samostatného kontajnera odpovede s identifikátorom, podľa používateľom dodaného výrezu Elements. Pôvodný formát zostáva podporovaný. Pri zmiešanej alebo nejednoznačnej štruktúre sa signál neakceptuje. Kontrola GitHubu, presný posledný riadok, ochrana pred duplicitou a výzvy platformy zostávajú zachované. Nová štruktúra správy používateľa a následné odoslanie nie sú overené na živom rozhraní. Testy sú výhradne lokálne makety.

## 0.3.2 – oprava viditeľnosti obalu správy

Explicitne označený obal správy s CSS `display: contents` sa rozpozná, pokiaľ má viditeľný text. Kontrola roly, poslednej odpovede, presného signálu, jednoznačného ID, GitHubu, výziev platformy a ochrana pred duplicitou ostávajú zachované. Nové diagnostiky: `SIGNAL_ROLE_METADATA_MISSING`, `SIGNAL_NO_VISIBLE_TURNS`, `SIGNAL_LAST_TURN_USER`, `SIGNAL_USER_TURN_MISSING`. Oprava je overená na lokálnych maketách, nie na živom ChatGPT.

# AgentWatchdog 0.3.1 – oprava detekcie signálu

## Aktualizácia z 0.1.0 / 0.1.1 / 0.2.0

Rozbaľte ZIP **do pôvodného adresára** rozšírenia, prepíšte súbory a obnovte rozšírenie na `chrome://extensions`. Neodinštalujte ho. Existujúci lokálny záznam, agenti, GitHub token, história a projektové profily zostávajú v Chrome. Staré konfigurácie dostanú `autoContinue: true`; dovtedy spustené agenty sa pri migrácii jednorazovo pozastavia (`UPGRADE_RESUME`). Po doplnení protokolu ich spustite cez Resume. V editore agenta je prepínač automatického režimu; vypnutím sa vrátite k manuálnemu režimu 0.2.0.

## Zapnutie

1. Vložte text z `AGENT_PROTOCOL.md` do spoločných inštrukcií projektu ChatGPT (alebo ho odovzdajte konkrétnemu agentovi). Rozšírenie projektové inštrukcie nemení.
2. Pri už otvorenej konverzácii bez nového signálu treba raz manuálne odoslať neutrálny pokyn na pokračovanie, pokiaľ je ďalšia práca povolená. Staré odpovede bez signálu automaticky nepokračujú.
3. V riadiacom paneli overte konfiguráciu GitHubu, zapnutý režim AW_CONTINUE a stlačte Resume/Start. Nové automaticky pridané konverzácie sú stále predvolene zastavené.

## Správanie

- Pri zapnutom režime sa lokálne overuje výhradne posledný neprázdny viditeľný riadok najnovšej odpovede asistenta, ktorý musí byť presne `AW_CONTINUE`. Text odpovedí sa neukladá, neposiela do externých systémov ani nepoužíva na diagnostiku technických blokérov. Do service workera sa vracia iba identifikátor označenej správy a stav UI. Pri manuálnom režime sa signál nevyhodnocuje.
- Odoslanie sa vykoná až po uplynutí odstupu a úspešnej kontrole GitHubu (ak je zapnutá). Rozšírenie znovu overí URL, signál, neprítomnosť Stop a rozpoznaných dialógov/alertov, prázdny a použiteľný editor. Vloží nakonfigurovaný pokyn do editora a použije iba viditeľné povolené tlačidlo Send. Neodosiela požiadavky internému API ChatGPT, neobchádza vypnuté tlačidlá ani automaticky nepotvrdzuje dialógy. Pri nemožnosti odoslať sa pozastaví; pripravený text môže zostať v editore.
- Signál sa jednorazovo rezervuje do lokálneho úložiska **pred** odoslaním. Počíta sa iba odoslanie, ktoré bolo potvrdené vznikom novej používateľskej správy. Nejasný výsledok alebo reštart počas odosielania spôsobí pozastavenie a rezervovaný signál sa znovu nepoužije. Po Resume sa čaká na nový signál. Súbežné sledovanie duplicitného pracovného balíka je pozastavené.
- Bez signálu je stav `WAITING / SIGNAL_MISSING` (s upozornením). Už použitý signál vedie k `AWAITING_GENERATION / SIGNAL_CONSUMED`. GitHub terminálny stav zastaví agenta, nedostupný alebo nejednoznačný stav blokuje odoslanie. Rozpoznaný dialóg/alert alebo existujúci používateľský draft spôsobí pozastavenie.
- Bezpečnostný protokol závisí od toho, že agent signál uvedie iba pri povolenom pokračovaní. Nezaručuje správnosť správania LLM ani rozpoznanie všetkých budúcich zmien UI. Neexistuje dokumentované stavové rozhranie ChatGPT, ktoré by garantovalo detekciu všetkých odmietnutí/kvót. Detekcia markera je lokálna a účelovo obmedzená, nie zber celých odpovedí; pravidlá používania služby vrátane zákazu automatizovaného získavania dát/výstupov a obchádzania obmedzení naďalej platia: https://openai.com/policies/eu-terms-of-use/. Nie je potvrdené, že OpenAI výslovne autorizuje tento spôsob automatizácie webového rozhrania.

## Zmena 0.3.1
Detekcia presného posledného riadka nevyžaduje element P ani jedinú konkrétnu štruktúru markdownu. ID správy môže byť na samotnej správe alebo jej jednoznačnom obale. Nečítajú sa staršie odpovede ani text používateľa ako signál. Citácie, ukážky kódu a ovládacie prvky nesmú byť zdrojom signálu. Ak stabilné ID chýba, stav SIGNAL_ID_MISSING odlíši problém s identitou od SIGNAL_MISSING. Existujúce ochrany pri odoslaní ostávajú nezmenené.

## Overenie 0.3.0

- `npm test` – 36/36 PASS (vrátane dvoch integračných testov s maketou Chrome service workera, simulovaných 15 agentov, GitHub GET, rezervácie, obnovy po prerušení).
- `python tests/probe_dom.py` – 14/14 PASS (lokálne HTML makety).
- `python tests/signal_dom.py` – 21/21 PASS (lokálne HTML makety; odoslanie testované s testovacou náhradou kontroly originu iba v pamäti testu; samostatný test potvrdzuje, že nezmenená produkčná kontrola odmieta lokálny origin). Test nekomunikuje s ChatGPT.
- Pokus o otvorenie simulovanej adresy `https://chatgpt.com/c/aw-fixture` v testovacom prehliadači skončil `ERR_BLOCKED_BY_ADMINISTRATOR`. Ďalšie browserové testy používajú výhradne `about:blank`, bez externých požiadaviek. Plný integračný test rozšírenia s reálnym Chrome, skutočnými odpoveďami, kartami na pozadí a 15 živými konverzáciami: NOT RUN. Testovací súbor `tests/browser_smoke.py` je historický, z verzie 0.2.0.

---

## Historická dokumentácia verzií 0.2.0 a starších (neplatí pre signálny režim 0.3.0)

# AgentWatchdog 0.2.0

## Aktualizácia z 0.1.1
Rozbaľte ZIP do existujúceho adresára rozšírenia, prepíšte súbory a obnovte rozšírenie na chrome://extensions. Neodinštalujte ho. Existujúci lokálny záznam watchdog sa nemení; nová verejná inštalácia nemá prednastavený žiadny projekt.

## Automatické pridávanie
1. Otvorte riadiaci panel a kliknite Automaticky pridať.
2. Vytvorte a vyberte vlastný projektový profil a kliknite Vyhľadať konverzácie.
3. Skontrolujte rozpoznané balíky a vyberte Pridať vybrané.
4. Nové záznamy sú zastavené; monitoring spustite cez Start.

Príklad profilu používa fiktívny repozitár fixture/alpha, vetvu main, coordination/QUEUE.json, kolekciu tasks, polia id/role/issue/status/dependencies, identifikátor projektu a regulárny výraz pre EX-XXX. GitHub token sa používa z existujúcej lokálnej konfigurácie. Čítanie používa iba GET. Koncové stavy (vrátane REVIEW) a duplicity sa nezaraďujú do hromadného importu. Existujúce agenty sa neupravujú. Pridávanie sa vykoná po používateľskom výbere, nie automatickým spustením úlohy.

Rozpoznávanie vychádza z názvu otvorenej karty a jej URL; úvodnú správu konverzácie nečíta. Pri nejednoznačnom názve použite manuálne pridanie. Ďalšie profily možno vytvoriť/editovať ako JSON v rozhraní Projektové profily.

Automatické odoslanie správ nie je implementované; pripravený cyklus vyžaduje používateľskú kontrolu a manuálne odoslanie.

---

# AgentWatchdog 0.1.1 – monitorovacie MVP

Vlastník projektu: Michal Holeš. Lokálne rozšírenie Manifest V3 pre Chrome 120+.

## Inštalácia
1. Rozbaľte ZIP do samostatného adresára.
2. Otvorte `chrome://extensions` a zapnite Režim pre vývojárov (Developer mode).
3. Kliknite Načítať rozbalené (Load unpacked) a vyberte adresár obsahujúci `manifest.json`.
4. Pripnite AgentWatchdog, otvorte existujúce konverzácie ChatGPT a kliknite na ikonu rozšírenia.
5. Pridajte sledované konverzácie a nastavte ich konfiguráciu. Kliknite Start.

## Funkcie a rozsah
- Nezávislé sledovanie konverzácií podľa URL / identifikátora chatu, aj na pozadí, pokiaľ Chrome kartu nezahodí alebo nezmrazí. Pri opätovnom otvorení sa hľadá rovnaký identifikátor.
- Nastavenia, história a počítadlá v `chrome.storage.local`. Service worker sa budí alarmom každých 30 s; presné časovanie nie je zaručené.
- Kontrola viditeľnosti tlačidla Stop a dostupnosti kompozitora; bez čítania odpovedí alebo interných API ChatGPT. Rozpoznávané dialógy a alerty spôsobia pozastavenie. Textové odmietnutia, výzvy na potvrdenie a kvóty bez samostatného alertu nemožno spoľahlivo rozpoznať len podľa tlačidla.
- **Táto verzia automaticky neodosiela pokyny.** Po stave READY kliknite Pripraviť pokyn, skontrolujte odpoveď v otvorenej karte, vložte skopírovaný pokyn a odošlite ho. Po skutočnom odoslaní potvrďte cyklus na paneli. Toto je odchýlka od požadovaného finálneho produktu, nie dokončená automatizácia. Počítadlo a čas odoslania sú založené na tomto potvrdení používateľa.
- Slovenčina/angličtina (technické kódy stavov a dôvodov zostávajú v angličtine), svetlá/tmavá/systémová téma, hromadné ovládanie a história.

## GitHub
Voliteľné oprávnenie `https://api.github.com/*`. Používa iba GET na oficiálnych endpointoch `/repos/{owner}/{repo}/issues/{number}` a `/repos/{owner}/{repo}/contents/{path}?ref={branch}`. Na súkromné repozitáre použite fine-grained PAT obmedzený na potrebné repozitáre, Contents: Read-only a Issues: Read-only. Token sa ukladá lokálne nešifrovaný; nevkladá sa do logov ani obsahu stránok. Bez tokenu môže fungovať verejný repozitár. Pri chybe API nie je agent pripravený. Pri mnohých unikátnych endpointoch nastavte interval s ohľadom na limity GitHub API; identické endpointy sú v jednom kontrolnom cykle zlúčené. Limitovanie GitHubu zatiaľ nemá osobitný trvalý backoff.

Príklad JSON:
```json
{"packages":[{"id":"EX-001","status":"DONE","dependencies":[]},{"id":"EX-002","status":"WAITING","dependencies":["EX-001"]}]}
```
Nastavte collection `packages`, ID field `id`, status field `status`, dependency field `dependencies` a ID balíka `EX-002`. Podporované sú polia objektov a mapy objektov podľa ID; kolekcia môže byť aj v koreňovom poli. Závislosti sú pole identifikátorov; predvolené dokončené závislosti sú DONE/INTEGRATED. WAITING prejde do pripravenosti pri splnení závislostí iba pri zapnutej príslušnej voľbe. Neznámy alebo nejednoznačný stav blokuje pripravenosť. Uzavreté Issue alebo terminálny stav ukončí monitoring konkrétneho agenta. Pri použití iba Issue sú mapované názvy jeho labels. Pri kombinácii JSON + Issue má uzavreté Issue prednosť; inak sa používa stav JSON.

## Testy
`npm test` (Node.js 22, bez npm závislostí). 14 jednotkových testov prešlo. Browserový test v `tests/browser_smoke.py` je dostupný pre Playwright a Chromium; v tomto prostredí sa nepodarilo spustiť service worker pri načítaní rozšírenia (timeout), preto nie je potvrdená plná funkčnosť v reálnom Chrome, pripojenie k živému GitHubu ani živé ChatGPT selektory. Testovacie URL sú simulované, nie reálne konverzácie.

## Dokumentácia
- https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle
- https://docs.github.com/en/rest/repos/contents
- https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
- https://openai.com/policies/eu-terms-of-use/

## Zmena 0.1.1
Rozšírená detekcia kompozitora, vrátane vnorených editorov, ProseMirror, ARIA textbox a editorov v známom formulári. Nejednoznačné editory zostávajú v UNKNOWN. Automatické odoslanie nie je implementované. Aktualizácia: nahraďte súbory v pôvodnom adresári rozšírenia a kliknite Obnoviť na chrome://extensions; tým sa zachová jeho identita a lokálne nastavenia.
