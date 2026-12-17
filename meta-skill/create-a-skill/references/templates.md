# Templates per skill type

Pick the template that matches the capability, then fill it in. Section titles are suggestions; keep only the sections the skill needs.

## 1. Cognitive procedure

For knowledge work an agent does with text and tools: write a report, review a contract, plan a campaign, debug a service.

```markdown
---
name: <name>
description: <What it does>. Use when <trigger>.
license: MIT
---

# <Title>

## When to use
<Situations that trigger the skill, and situations that do not.>

## Inputs
<What the agent needs from the user before starting; what to ask if it is missing.>

## Steps
1. <Action> — check: <how to know it worked>.
2. …

## Output
<The format of the result, with a short example.>

## Pitfalls
<Common mistakes and how to avoid them.>
```

Reference files: one per long sub-procedure or lookup table.

## 2. Embodied motor skill

For a physical task a robot could perform: fry an egg, fold a towel, water a plant. The cognitive part still works for a chat agent; the embodied layer is extra.

```markdown
---
name: <name>
description: <What it does>. Use when <trigger>.
license: MIT
metadata:
  io.pluganything/embodiment: "<body class, e.g. manipulator>"
  io.pluganything/sensors: "<e.g. camera, thermometer>"
  io.pluganything/actuators: "<e.g. gripper>"
---

# <Title>

## Goal and end state
## Steps (for a person or a planner)
## Safety
<Hazards and when to stop. Always present.>

Robots: load [embodied](references/embodied.md).
```

`references/embodied.md`: preconditions, physical principles, parameters with units and sources, success checks per step, stop signals, safety limits. Declare which body classes the values hold for. See the `io.pluganything/embodied` extension on the site for the exact conventions.

## 3. Discipline

For a broad practice learned over time, such as kung-fu, a musical instrument or a craft. One skill covers the discipline; each technique is its own reference so the agent loads only the one it needs.

```
martial-arts/kung-fu/
├── SKILL.md                     # what the discipline is, how to teach it, safety, index of techniques
└── references/
    ├── principles.md            # balance, base of support, kinetic chain
    ├── stances/horse-stance.md  # one technique per file
    └── techniques/…
```

Each technique file follows the same shape: prerequisites, execution, common errors, progression, safety. `SKILL.md` keeps an index that says when to load each file.
