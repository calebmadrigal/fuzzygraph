# Prompts used to build FuzzyGraph

Note that FuzzyGraph was originally written by hand, and was built on a previous project from 2016: https://truthygraph.github.io/.

But as of 2026-12-09, I (Caleb) decided to start recording all prompts used in FuzzyGraph development moving forward.


## Prompt 1 (2026-12-09)

Bump to fuzzygraph version 5.0.0. Make the appropriate changes to do_build.sh to bump to v5 (so that v4.6.4 is the last v4.html.

Implement the multiple equation logic. This will replace the singular equation field with a list of equations. New equation boxes will show up once "Enter" is pressed in the equation. Equations will have a X (delete) button on the far right. Equations can also be turned on and off, and can be given more or less weight when combining. The weight can be edited by opening the equation in a modal (what is currently the expand button).

Also make it where the buttons (x, y, x^2, etc) are hidden in general, but show up below the currently-selected equation text field.

Make it where various Combine modes are allowed (Multiply, Overlay, Intersection, and Addition). Make Multiply the default.

The "+" button should still work. It may be better to move it below the equation field, and instead of being "+", it could be a "..." icon.

Also expand the width of the sidebar to be like cymatics.art.

Make sensible changes to the variable name (equation to equations), and allow it to be a list instead of a single string. Note that this may be a breaking change to previous versions. If it's simple to maintain backward compatibility though, that might work.

Ask if there are any questions.


## Prompt 2 (2026-12-09)

Make the sidebar a little wider.

Make the equations look like they are in more of a list box control. And make there be an settings symbol to the left of each. If clicked, this opens a settings modal for that equation (which also has a larger equation editor in it). This modal should have an enable/disable slider, and a weight slider (0 to 100) - used when combining equations. It should also have a remove button. Keep it small and simple.

Also restructure the buttons (x, y, ^2, etc) to instead be in a virtual keyboard that appears on the bottom of the screen. It automatically pops up when an equation field has focus. Move all the buttons into here, and remove the "..." button - putting all the buttons within that popup into this equation virtual keyboard. Also add undo/redo buttons. 

Change the FuzzyGraph logo at the top to have a more fuzzy halo (like cymatics.art).


## Prompt 3 (2026-12-09)

Add an "x" (delete) button to the equation text area on the far right (floating in the text area).

In the save modal, add a Save As dropdown (like in cymatics.art) which has 2 options: Image (PNG) and HTML (Full app). the HTML (full app) downloads a copy of fuzzygraph with the configured settings embedded.


## Prompt 4 (2026-12-09)

In the equation settings modal, add a smoothing option that smooths out the equation (like the Smooth slider in cymatics.art).

