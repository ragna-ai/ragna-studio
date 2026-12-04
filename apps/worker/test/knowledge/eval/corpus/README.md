# Retrieval eval corpus

Texts for the knowledge retrieval eval. `manifest.json` lists each file with its language, source and license.

German and English documents are separate texts, never translations of each other. The German laws are the distractors for each other: all are labour law with similar vocabulary.

| Files                                                                                                                                                                                                                        | Source                                                                                                                                        | License                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| German: `bundesurlaubsgesetz`, `arbeitszeitgesetz`, `entgeltfortzahlungsgesetz`, `teilzeit-befristungsgesetz`, `kuendigungsschutzgesetz`, `nachweisgesetz`, `mindestlohngesetz`, `arbeitsschutzgesetz`, `mutterschutzgesetz` | [gesetze-im-internet.de](https://www.gesetze-im-internet.de/), full texts converted from the official XML. Section numbers and headings kept. | Official works without copyright (§ 5 UrhG)    |
| English: 17 pages of the user docs                                                                                                                                                                                           | `apps/docs/src/content/docs/` of this repository, MDX converted to plain Markdown. `manifest.json` has the URL of each page.                  | AGPL-3.0-only, like the rest of the repository |
