# Last Drop Lab Sketch Engine
A rendering guide for the experiment studio, challenge board and results. Proposed v1 · December 2026.

## One visual language for every experiment
A creator selects a paper plane and changes its launch angle. The card, editor and shared result all show the same folds, ink and shading. Only the angle and its annotation change. A new creator can publish that experiment without drawing an illustration.

## What exists today
The Field Notes HTML prototype draws the plane with SVG paths, two hatch patterns, arrow markers and a seeded displacement filter. The React starter has a challenge workbench and API types. Its package manifest does not yet include Rough.js or Three.js.

## The first release
Extract the plane into a reusable SVG component. Add a pendulum as a second template to test reuse across subjects. Keep the approved impossible triangle logo as fixed vector artwork. It should never change shape when the scene seed changes.

> The physics model owns measurements. The Sketch Engine receives geometry and results, then draws them. No server GPU or E2B sandbox is required for this drawing step.

---

# How the drawing works
Choose the lightest renderer that preserves the interaction. Most challenge cards need a single static SVG.

## Rendering choices
SVG | Use authored paths for folded surfaces, instruments and the logo. Keep labels, angle arcs, scales and measured traces exact.
Rough.js | Generate irregular outlines and hatched fills for simple shapes. Reuse a stable positive seed for each object. Avoid adding the SVG displacement filter to a stroke that is already rough.
React | Share a SketchFigure component across cards, the workbench and results. Pass the scene, display mode, accessible title and description as props.
CSS | Animate a transform or opacity on deliberate interaction. For reduced motion, show the final state immediately. Provide keyboard equivalents for hover actions.
Three.js | Load only for real rotation or depth. Start with an orthographic camera, flat materials and selected edges. Provide an SVG preview if WebGL is unavailable.

## Starting values from Field Notes
Ink #222723 · Paper #F8F6EF · Annotation blue #214AC3. Use dark ink for physical objects and blue for annotations. Identify series with direct labels and dash patterns as well as colour.

The plane uses a 640 × 345 viewBox, a 2-unit outline and 5-unit hatch spacing at 29°. The secondary hatch uses 4 units at 68°. At card size, reduce line density or use a flat tone. Keep interface text in a readable UI font.

> Use handmade detail where it explains form. A measured trajectory must pass through the projected data points. Never jitter its coordinates for style.

---

# From prompt to preview
An AI assistant can suggest a template and values. The user reviews the units and constraints before publication. The following example is an illustration request, independent of the solver.

~~~json
{
  "schemaVersion": 1,
  "template": "paper-dart",
  "templateVersion": 1,
  "styleVersion": 1,
  "seed": 70,
  "params": { "launchDeg": 18 },
  "mode": "preview"
}
~~~

## What happens at each step
01 · Validate | Accept only registered template IDs and versions. For this template, require a finite angle from 0 to 35 degrees. Reject unknown fields, scripts, raw SVG and external URLs. Validate again at the API boundary.
02 · Resolve | Look up paper-dart v1. Resolve the approved geometry, anchor points, label text and style tokens. Prefix SVG definition IDs per mounted figure so multiple cards never share the wrong patterns.
03 · Draw | Rotate the plane around its launch anchor relative to its authored pitch. Recompute the arc and label from the same angle. Moving from 18° to 25° changes pitch by 7°. Keep the paper texture stable.
04 · Run | Before simulation, label the drawing “Preview”. Show a range or flight path only when a run supplies it. If a result contains two scores, show those values without inventing intermediate samples.
05 · Publish | Save the validated scene, versions and seed with the challenge revision. Link any measured overlay to its run ID. Forks inherit the scene and seed. Editing inputs clears the active result until a matching run exists.

> If no template fits, show the challenge title, metric and a generic diagram placeholder. Let the creator request a new template. Never guess the missing physics.

---

# Where the code goes
Start inside last-drop-lab/apps/web. Keep rendering code separate from the challenge API and solver. The paths below are proposed additions unless marked existing.

~~~text
features/sketch/
  SketchFigure.tsx       accessible figure and caption
  scene.ts               types, validation and migrations
  registry.ts            approved templates by ID and version
  tokens.ts              ink, hatch, type and motion settings
  primitives/            Arrow, Hatch, AngleArc, Label
  templates/             PaperDart, Pendulum
  renderers/             SvgScene, ThreeScene
  tests/                 fixtures and visual comparisons
~~~

## Integration order
1. Brief | Mount a static figure in the existing features/Workbench.tsx Brief tab. Extend Challenge in lib/api.ts and the API response with an optional scene. Older records must still render normally.
2. Test | Bind the slider and illustration to one state value. Cache static geometry by template version, style version, seed and normalized parameters. Keep result overlays separate and keyed by run ID.
3. Results | The current Entry type has baseline and variant values. Add a versioned run reference before rendering time series. Provide a text summary and data table beside any measured plot.
4. Board | Reuse static previews. Load 3D only when a user opens a relevant experiment. Stop rendering offscreen and dispose of geometry, materials and textures on unmount.

## Review before release
Verify 320 px and desktop layouts, keyboard control, reduced motion, missing WebGL and an invalid scene. Compare the same saved scene across reloads and forks in a pinned browser. Test two figures side by side. Confirm style changes leave solver inputs and scores untouched.

Implementation references
https://github.com/rough-stuff/rough
https://threejs.org/docs/pages/OrthographicCamera.html
https://threejs.org/docs/pages/EdgesGeometry.html
