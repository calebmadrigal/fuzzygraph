# FuzzyGraph.com/Fractal

A fractal space ship.



## Prompt 1 (2026-12-07)

Build a new Single-File Web App called "FuzzyGraph / Fractal" in the directory: /Users/caleb/Repos/fuzzygraph/fractal, using the same build pipeline as used in fuzzygraph (/Users/caleb/Repos/fuzzygraph) and cymatics.art (/Users/caleb/Repos/cymatics.art). You can use the same fractal logic already done in fuzzygraph. But this web app will be specialized for fractals. It will be setup so that the equation can be modified, but will have 2 presets: Mandelbrot and Julia (which will load the right config into the evolution rule (equation editor). Have max iterations and interations as params.

Make sure to have the same style (including color schemes) and UI structure as both fuzzygraph - have a top nav bar, and make the title say "FuzzyGraph / Fractal", with the app download button, as well as the Share, Save, Open, and Help buttons. And have the side bar (with the Basic/Advanced slider, and make the Basic/Advanced slider work the same as in Cymatics.art). In this case, have the following sections:

Section: Fractal definition

Section: View Controls. Make this section the same as cymatics.art.

Section: Animation

Animate options will include the ability to animate any parameter in the app. These params should be listable.  For example, Color start, hue shift, julia r and julia c values, zoom, etc. Design the UI so multiple animations can be defined. Define a number of steps for animation cycle (similar to cymatics.art). Users can configure, for example, Animation steps, Rotation, and Animation speed (steps per second) - configure as sliders as in cymatics.art. Also define, for each animation, the behavior. There should be an ability to simply loop around - for example if animating color start, and there are 16 animation steps, and the animation is 16, color offsets between 0 and 256 should cycle equally in 16 steps. For rotation, each step would be 360/16 degrees per step, etc.

In this section, there will also be a "Zoom Flight" button. If clicked, the zoom will start increasing (optionally visualize a simple space ship at the cursor - at the point of zoom), and the user will be able to pan by moving the cursor (if over the main display area), or using the up,down,left, and right keys (or w, a, s, d). mode will also have a zoom speed slider to slow down or speed up. The user can pause, start, or stop the "Zoom Flight".  Other animations can be happening when doing a zoom flight. 

Section: Color. Make this section the same as cymatics.art and fuzzygraph.

Make sure to have the same "≈ Built by Caleb Madrigal ≈" section at the bottom of the side bar  and in the Help modal.

Make sure to have the same main view area controls as cymatics.art.


## Prompt 2 (2026-12-07)

When zooming in, resolution/quality degrades after a certain zoom - take lessons from the fuzzygraph implementation to make zoom work better. Also Change the animation, so that animation steps/speed can be defined per animation. Also make it where individual animations can be paused. Show animations in a list item box. Change the Help text "Built by Caleb Madrigal · Version x.y.z" to match the styling of cymatics.art. Set version to 0.0.1.


## Prompt 3 (2026-12-08)

Make it where the flight recorder can record the flight. And add logic to save the recorded flight as a video, or as an html file (which saves the zoom turns and such as data). Also make it where, for animating, more than 60 steps can be used (no maximum). Also make it where other animations can be saved as videos. Ensure that for zoom in videos, the frames are rendered to high resolution.


## Prompt 4 (2026-12-08)

After around 800000% zoom in, rendering slows down substantially; what is the reason for that slowdown?

## Prompt 5 (2026-12-08)

Is it possible to keep the rendering on the GPU by doing some kind of math trick to preserve the detail with the allocated numeric space (such as keeping the first part of the coordinate values in a number that applies to all within the window)?

## Prompt 6 (2026-12-08)

Implement GPU perturbation rendering for the Mandelbrot and Julia presets so deep zoom stays fast during Zoom Flight and video export. Keep the existing CPU fallback for edited equations.

## Prompt 7 (2026-12-08)

Remove the cap on max zoom, and remove the separate zoom flight button - there should only be a record flight button.

## Prompt 8 (2026-12-08)

Also make it where, if an html file is saved and animation is playing, make the animation be playing by default when the saved app html file opens.

## Prompt 9 (2026-12-08)

Make it where, if there is a recorded flight, when the save html file option is hit, it gives the option to save the flight in the html file. This should record the flight path, and when the file is opened, it should start where the flight started.


## Prompt 10 (2026-12-08)

If include recorded flight is pressed, make the flight replay automatically when the saved html file is opened.
