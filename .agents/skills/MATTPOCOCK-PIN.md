# Matt Pocock skills: vastgepinde pilotkopie

Pilot (Joey akkoord 04-12-2026, fase 2): vier skills uit `mattpocock/skills`, alleen in deze repo.

| | |
|---|---|
| Bron | https://github.com/mattpocock/skills |
| Versie | tag `v1.3.2` |
| Commit | `d1478fcb140db0b93c0c8df17bcfd311844749d0` |
| Licentie | MIT, zie `LICENSE-mattpocock-skills` |
| Skills | `tdd`, `code-review`, `diagnosing-bugs`, `pr` (map `skills/engineering/<naam>` in de bron) |

## Waar

- `.agents/skills/<naam>/`: de echte bestanden (Codex leest repo-skills hier).
- `.claude/skills/<naam>`: symlink naar dezelfde map (Claude Code). Eén kopie, dus geen drift.

## Lokale afwijkingen van de bron (de enige)

1. `SKILL.md`: `disable-model-invocation: true` toegevoegd aan de frontmatter (Claude start de skill niet zelf).
2. `agents/openai.yaml`: `policy.allow_implicit_invocation: false` toegevoegd (Codex start de skill niet zelf).

Gevolg: een skill draait alleen als de opdracht hem expliciet noemt (`/tdd`, `$tdd`, enz.). Dev Lead kiest per uitvoeringsmodus welke skills in de opdracht staan.

## Bijwerken

Geen auto-update en geen globale installatie. Een nieuwe versie gaat via een aparte PR: diff tegen deze commit lezen, scripts en afhankelijkheden controleren, de afwijkingen hierboven opnieuw toepassen, de pin in deze tabel bijwerken. Niet mergen zonder Joey.

Controle dat de kopie klopt met de bron (verwacht: alleen de twee afwijkingen):

```bash
git clone --quiet https://github.com/mattpocock/skills /tmp/mp && git -C /tmp/mp checkout --quiet d1478fcb140db0b93c0c8df17bcfd311844749d0
for s in tdd code-review diagnosing-bugs pr; do diff -r /tmp/mp/skills/engineering/$s .agents/skills/$s; done
```
