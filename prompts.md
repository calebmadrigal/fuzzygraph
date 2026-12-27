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


## Prompt 5 (2026-12-09)

Make the weight param be a text area that takes floats instead of a slider.

In the equation settings modal, make the equation area only expand to the size of the equation (don't default to so large a text area). But keep it as a text area - default to 2 lines.


## Prompt 6 (2026-12-09)

Add animation. This should work where if a user types a variable name (other than x, y, r, and t) into an equation, that creates a slider that allows that constant to be adjusted. The slider should default to sensible defaults for a min and max, and clicking on the min or max should allow the user to type in exact values. The slider should appear below the equation. There should also be a Play/Pause button to the left of the slider, as well as a Settings icon below it. The settings should allow 2 modes: ping pong and repeat. Ping pong should move the value from the min to the max and back, whereas the repeat should start at the min value, go to the max, and then repeat the loop back at the min again.

Also make it where the FuzzyGraph logo at the top is a hyperlink to fuzzygraph.com.


## Prompt 7 (2026-12-09)

Add an Animate section below the Controls section (and rename the Controls to View Controls). The animate section should list all animations (including those set in the Equations constant sliders), and it should allow the user to animate other various settings: Color start, hue shift, saturation, luminosity, zoom, rotation, min override, max override, and fuzzy level. If one is defined, it should have similar animation controls as those in the equations section. Make it default to sensible min and max values (which are editable), and allow ping pong and repeat modes. All animations should also have a steps  and speed settings.

Make the color map dropdown be wider to match the other controls in the now wider sidebar (so it lines up).

Also change it where all sliders show the value with a dotted underline that can be clicked to enter an exact value (like in cymatics.art).

Also add  Video as a Save As option in the save dialog. This should have the same kind of controls as the Video save in cymatics.art.


## Prompt 8 (2026-12-09)

Move the fuzzy level value to the right (to match the other slider value positioning).

Also, in the animation Playback types, add Reverse Repeat as an option (which moves from max to min).


## Prompt 9 (2026-12-09)

Make it where, if a variable is used in more than one equation (like p being used in multiple equations), when that variable is animated, it should apply to all equations. Also, in the Digital Cymatics Equation Generator, make it where the params frequency, amplitude, and phase can be assigned a variable (instead of an exact value). When that happens, once the equation is inserted, a variable animation will appear below that equation (as happens in other equations). If multiple equations use the same variable, group those equations and put the animation item below them.

Also, in the animate section, add a Play all and Pause all buttons. That way, users can get all the animations to sync up more easily.


## Prompt 10 (2026-12-09)

In the animation section, truncate the variable names so they don't go to a new line in order to avoid sizing oscillations.

In the equations list, make the equation list expand vertically so that it never needs a separate scroll bar that is separate from the side bar scroll bar.

In the digital cymatics equation generator, add wave form types: square, sawtooth, and triangle (like in cymatics.art), in addition to the existing sinc and sine.


## Prompt 11 (2026-12-09)

Make it where for animation, 30 steps and 30 steps/second is default.

In the equation settings, add a rotation feature so each equation can be rotated.


## Prompt 12 (2026-12-09)

Merge the FuzzyGraph/fractal app logic into FuzzyGraph. Instead of having a "Fractal definition" section in the side bar, this should allow the fractal to be inserted as a list item which will show up in the equations list using the current function call notation used in FuzzyGraph (along with all params such as iterations, max_iterations, escape_radius, julia_r and julia_c. Add a Fractal section to they virutal keyboard that allows inserting one of these. Ensure that this can be implemented in a way where the FuzzyGraph/Fractal rendering for deeper zoom can be maintained. If it can't pause and ask clarifying questions.

In the animate section, add a Zoom flight as an animation option. If this is selected, it will any other animations will continue (if they are currently playing), and the user can record a flight. If a zoom fliht is recorded, the similar save options will appear in the save dialog as those defined in FuzzyGraph/Fractal. A recorded flight will be available as an animation which can replay automatically if desired.


## Prompt 13 (2026-12-09)

Truncate the fuzzy level to one decimal place.
Make color start be treated as an integer everywhere (including in animation values).
Use a slider for color start. Also, for some reason, it appears that animationing color start from 0 to 256 (and repeating) is not smooth, unlike FuzzyGraph/Fractal (file:///Users/caleb/Repos/fuzzygraph/fractal/dist/index.html). Is there some reason more like 512 as a max produces smooth color cycling? Shouldn't there only be 256 colors?


## Prompt 14 (2026-12-09)

Add the ability to delete a recorded flight (like how you can remove other animations).

## Prompt 15 (2026-12-09)

Remove the space shop icon from the zoom flight record mode.

Smoothing in the equation modal doesn't appear to do anything. It should instead work similar to the fuzzy level (using exponents for smoothing or flattening).

The Julia and Mandelbrot modals should add a rotation entry.

Remove the Fractal section on the virtual keyboard and move Julia and Mandelbrot under Generators.

Also add a zoom text (zoom=50%) to the bottom right over the main view area (simlar to file:///Users/caleb/Repos/fuzzygraph/fractal/dist/index.html)


## Prompt 16 (2026-12-09)

Add the ability to remove the entire zoom flight animation object (not just the flight, but also keep the remove flight button).

Replace the text "Combine" with "Combine mode" in the Equation section.


## Prompt 17 (2026-12-09)

Add a Play/Pause button similar to in Cymatics.art overlaying the main display area. Make this button below the other buttons, and only make it visible when there is a possible animation.


## Prompt 18 (2026-12-09)

Add a new animate mode called "Ping Pong Sine" (and capitalize "Pong" in the existing "Ping Pong" mode) that does the back and forth animation, but follows a sine wave instead of linear. Put Ping Pong Sine right below Ping Pong. Also change the field label from "Playback" to "Animate". Bump to version 5.0.1.


## Prompt 19 (2026-12-09)

Add ≈ to the virtual keyboard right to the right of =. Remove the exponent button (since it is already covered by power), and put SP (space) where the current exponent button is.


## Prompt 20 (2026-12-09)

Change the default settings to use the equation "y ≈ a*sin(2x)", where a animates between -1 and 1 using Ping Pong Sine, 60 steps and 60 steps per second. Also make it where the error value display next to the x and y coordinates) changes automatically when the value under it changes (similar to how cymatics.art works).


## Prompt 21 (2026-12-10)

There is something that causes the main view area to shift to the right upon page load. I think it's the side bar sliding out. See if you can fix this so this shifting animation doesn't happen when the page loads.


## Prompt 22 (2026-12-10)

Reduce share url size by not exporting default values (with the exception of equations), and don't export things like max_iterations or threshold if there is no equation they pertain to. Also, if values are really close to 0 (like for minOverride), just make it 0. Except for settings related to fractals (where zoom, julia_r, julia_c, x, and y can need extreme precision), truncate values in the share url to reduce length. For example, in the example, minOverride=0.0000018096930034516845&maxOverride=3.667048931121826, minOverride should be set to 0 and maxOverride should be set to 3.67. Bump to v5.0.2.


## Prompt 23 (2026-12-10)

Make it where animation should be on or off (depending on what is on or off at the time of sharing). If there is a variable being animated for example (like a in the default example), the animation parameters need to be saved rather than the exact value of that variable at the time of saving.


## Prompt 24 (2026-12-11)

Add logic so that if there are animating variables, the values and directions of movement of those variables is saved in url. Also reposition the FuzzyGraph logo so it is centered over the left side bar (right now, it's skewed a little left). Bump to version 5.0.3.


## Prompt 25 (2026-12-11)

Make Ping Pong Sine be at the top of the animation dropdown, and make it the default.


## Prompt 26 (2026-12-12)

Make changes to allow ceil, floor, round, and the modulus operator (%) to work with GPU rendering. Bump to v5.0.4.


## Prompt 27 (2026-12-12)

In mobile mode, opening the virtual keyboard can cause the screen to widen which requires scroll. Fix that. Also make backspace be available on every virtual keyboard tab. And on the various text input fields (like the slider input values), make sure the keyboard shown contains backspace and the negative sign. bump to v5.0.5


## Prompt 28 (2026-12-13)

Make it where the FuzzyGraph logo is centered in mobile mode. Also make it where, in mobile mode, if the user is editing a text input (like a slider value), ensure that text area is not hidden by the virtual keyboard. Also move the rendering of sinh and cosh to be GPU-rendered. Bump to v5.0.6.


## Prompt 29 (2026-12-13)

Make it where, in mobile mode, when the control panel has to move up (so the text area is visible), the graph isn't showing below it - make it where the panel extends up - doesn't just get moved up. Also make it where the numeric virtual keyboard is used for these text inputs. Bump to v5.0.7.


## Prompt 30 (2026-12-13)

In mobile mode, the standard numeric keyboard is appearing on text input fields (like the slider values) - make it where, instead, it is a custom virtual keyboard including the numbers, the negative sign, and the period.


## Prompt 31 (2026-12-13)

Now, in mobile mode, the virtual keyboard that pops up in the slider text inputs disappears whenever any key is pressed. Fix this.


## Prompt 32 (2026-12-13)

Add necessary additions to make FuzzyGraph a Progressive Web App. Bump to version 5.1.0.


## Prompt 33 (2026-12-15)

Add a url shortener service. Use cloudflare d1. Make it where, if online, share urls are short by default. If in offline mode, unshortened links should be shared.
Bump to v5.2.0.


## Prompt 34 (2026-12-15)

It looks like in share links, the maxOverride is not being picked up. For example, this one has the maxOverride share link, but it is not loading. Fix this and check other variable to make sure they all work. Bump to v5.2.1.


## Prompt 35 (2026-12-16)

Add save filename to image save modal (like video and html). Bump to v5.2.2.


## Prompt 36 (2026-12-16)

Add an easter egg so that, when the equation is "0", the equation field is replaced by this:

> function f(x,y){ if(!f.field){ const c=document.createElement('canvas'),w=c.width=768,h=c.height=704; const g=c.getContext('2d'),lines=['In the beginning','was the Art,','and the Art was','with God,','and the Art was God.']; g.textAlign='center'; for(let i=0;i<5;i++){ g.font=(i===4?'italic 70':'64')+'px Georgia, serif'; g.fillText(lines[i],384,[150,222,331,403,533][i]); } const a=g.getImageData(0,0,w,h).data,d=new Float32Array(w*h); for(let i=0;i<d.length;i++)d[i]=a[4*i+3]>127?0:128; for(const s of [1,-1]){ for(let j=1;j<h-1;j++)for(let k=1;k<w-1;k++){ const i=s===1?j*w+k:(h-j)*w-k-1,p=i-s*w; d[i]=Math.min(d[i],d[i-s]+1,d[p]+1,d[p-1]+1.414,d[p+1]+1.414); } } for(let i=0;i<d.length;i++)d[i]=a[4*i+3]>127?.14*(1-a[4*i+3]/255):Math.min(1,.08+.92*(1-Math.exp(-d[i]/12))); f.field=d; } const u=384+64*x,v=315-64*y,i=Math.floor(u),j=Math.floor(v); if(i<0||i>=767||j<0||j>=703)return 1; const p=j*768+i,d=f.field,a=d[p]+(d[p+1]-d[p])*(u-i),b=d[p+768]+(d[p+769]-d[p+768])*(u-i); return a+(b-a)*(v-j); }

Bump to v5.2.3.

Also make it set zoom to 50%


## Prompt 37 (2026-12-16)

That works, but it shows the Invalid Equation error text, and doesn't do the replacement till the focus leaves the text box. Is it possible to fix this without compromising the functionality in other cases?

Make it wait as long as it takes to trigger the Invalid equation text. Right now, it does the replacement too quickly. Also, instead of doing the replacement, just use the special function behind the scenes to render the text instead of putting it into the equation box.


## Prompt 38 (2026-12-16)

Update the fuzzygraph examples page (src/examples.html). Add the same styled top navigation bar that is used in FuzzyGraph, but only have the logo (which should instead say "FuzzyGraph / Examples"), and a button on the far right that says "Open FuzzyGraph".

Also update the example links by updating them to link to the latest version of FuzzyGraph (v5.html...). Make sure to adjust the parameters if need so that each example looks like the screenshot.

Also add 2 new examples to the top: 

https://www.fuzzygraph.com/s/9d2996f32f98
* Julia set oscillation

https://www.fuzzygraph.com/s/5a3de210bdcc
* Mandelbrot Set twilight

Use FuzzyGraph to save videos that are the same size as the other thumbnail images, and use these thumbnail videos on the exmaples page.

## Prompt 39 (2026-12-16)

Add https://www.fuzzygraph.com/s/fb347f634042 ("Major triad") as the first example on the examples page. Add a video thumbnail similar to the others.


## Prompt 40 (2026-12-16)

Add https://www.fuzzygraph.com/s/159399366875 as an example. This one just needs an image thumbnail. Add this to the bottom of the examples.


## Prompt 41 (2026-12-16)

Add fuzzygraph.com/s/c2864210b02e as an example, and generate a video thumbnail. Make this replace the dipole.png example.

Also, in the examples that you updated earlier, a number of them (like the fuzzy graph associated with  quasarequation_gnuplot2.png) have a bunch of min and max functions in the equation. Remove those and restore the original equations. Use the min and max overrides if necessary, rather than tweaking the equations.


## Prompt 42 (2026-12-16)

Change default settings to instead use the equation "y ≈ a*x^2", and make animation go from -3 to 3. Bump to version 5.2.4.


## Prompt 43 (2026-12-16)

Label the lineblackhole_plasma.png example as "Slash Dot Equation". Label the quasarequation_gnuplot2.png example as "Quasar Equation". Label the seed_of_life_bw.png example as "Seed of Life". Label the julia_spiral1.png example as "Julia Spiral". Label the phi_inferno.png example as "Phi equation". Label the seedoflife_rainbow.png example as "Polar Seed of Life". Label sinc_cool.png example as "Sinc". Replace the twocircles_magma.png example with the image ~/Downloads/vesica_piscis.png and use the label "Vesica Piscis", and update link to be https://www.fuzzygraph.com/s/8deb684c7dd9.  Replace the triwavicle.png example with the video ~/Downloads/tri_wavicle.mp4 and update link to be https://fuzzygraph.com/s/715487bb85d1.

## Prompt 44 (2026-12-16)

Update the parabola_viridis.png example to point to https://fuzzygraph.com/s/184ba3424d55 and use the thumbnail at ~/Downloads/parabola_viridis.png, and label it "Parabola Viridis". Update the cubic_rainbow.png example to use the ~/Downloads/cubic_rainbow.png file and update to link https://fuzzygraph.com/s/852ce0cae077. Update the infinity_inferno.png to use the ~/Downloads.infinity.png thumbnail and link https://fuzzygraph.com/s/287865605631, and label it "Infinity Equation". Update the heart_inferno.png example to use the thumbnail at ~/Downloads/heart_equation.png, and use link https://fuzzygraph.com/s/94c7cd971d11 and label "Heart Equation". Add the label to the julia_lightning1.png example "Julia Lightning". Add label to ceil_spectral.png example "Ceil spectral". Add label to julia_burst.png example: "Julia Burst". Add label to thunderbird_rainbow.png example "Thunderbird". Add label to hex_fire_waves.png example: "Hex Fire Waves". Update the circle_plasma.png example to thumbnail ~/Downloads/circle_equation.png, link: https://fuzzygraph.com/s/f99eb6fa1bfd, and label "Circle Equation".


## Prompt 45 (2026-12-16)

Add label to sixfold-polar-cosine.png example: "Sixfold Polar Cosine". Add label to mandelbrot_fcenter_fuzzygraph.png example: "Mandelbrot fCenter". Update the blackhole_inferno.png example to use link  https://fuzzygraph.com/s/389be97e0dfd and image ~/Downloads/grok_blackhole.png and label "Grok Blackhole". Update Mandelbrot twilight example to use the thumbnail video: ~/Downloads/mandelbrot_twilight_1024.mp4. Add label to cubic_rainbow.png: "Cubic Rainbow". Update the sine_viridis.png example to use ~/Downloads/sine_virisis.png as the thumbnail, the label "Sine Viridis", and the link: https://fuzzygraph.com/s/09f77ae21195.


## Prompt 46 (2026-12-16)

Update the x example to link https://fuzzygraph.com/s/989ebff2e46a and thumbnail image: ~/Downloads/line.png, and label: "Line Equation". Update the sinc example to use thumbnail image: ~/Downloads/sinc_afmhot.png, and link: https://fuzzygraph.com/s/43ec6c218e36.


## Prompt 47 (2026-12-16)

Reposition the title on the fuzzygraph / examples page to be at the same height as the FuzzyGraph logo on the main page. And add a "≈ Built by Caleb Madrigal ≈" link (like on FuzzyGraph) to the bottom of the page with some padding/margin. Also add some more padding/margin below the nav bar before the example thumbnails start. Change "Caleb Madrigal" link color to match what is used on FuzzyGraph (the magenta color).


## Prompt 48 (2026-12-16)

Add an Examples link to the main FuzzyGraph nav bar, just to the left of Help, with the 2×2 rounded-square outline icon. Make sure it’s available in the mobile menu too.


## Prompt 49 (2026-12-16)

Change the icon color from magenta to white to match the other icon colors.

## Prompt 50 (2026-12-21)

Replace the "Hex Fire Waves" example on the fuzzygraph examples page with a link to this fuzzygraph: https://www.fuzzygraph.com/s/2e41f34c7eba and add a video thumbnail.


## Prompt 51 (2026-12-22)

In the digital cymatics equation generator, change "Distance from Center" to allow variable names (not just numbers). Bump to v5.2.5.


## Prompt 52 (2026-12-22)

Add this as an example: https://www.fuzzygraph.com/s/9d861664d996 (put it on the far right spot on the top row). Called it "Red sky sun". Use the thumbnail located at ~/Downloads/red_sky_sun_thumb_512.png.

## Prompt 53 (2026-12-23)

There's a bug with the video saving where the variables phase are not being saved correctly for video, but they are working for share and save html. Bump to v5.2.6.

## Prompt 54 (2026-12-23)

Change default equation/settings such that the animation variable a goes from 0.00001 to 5 (instead of -3 to 3). Also change the speed from 60 to 30. Bump to v5.2.7.

## Prompt 55 (2026-12-25)

Add tiles to FuzzyGraph (/Users/caleb/Repos/fuzzygraph). Add a new Render Mode control in the View Control setting below Show Axes. It will be a dropdown with the following: Continuous, Square Tiles, Hexagon Tiles, and implement the Square Tile and Hexagon Tile logic. Allow tile size to be defined in pixels. also allow the tile gap, Tile Rotation,, Tile offset X and tile offset y settings. Bump to v5.3.0.

## Prompt 56 (2026-12-25)

Add triangle tiles. Bump to v5.3.1.

## Prompt 57 (2026-12-25)

Implement the Filters section as described, including grain, blue noise and ordered dithering, animation controls, and reusing the graph calculation when only filters change. Bump to v5.3.2.

grain seems to work, but dither seems to do nothing.

Add Ordered Dither (listed as just Dither) and Grain to the render mode dropdown (instead of having a separate filters section).


TODO:
* Cross-hairs circular orbit example: https://www.fuzzygraph.com/s/1c4e7f29d6b8
* 8 rotated sines example: https://fuzzygraph.com/s/5a716c62d141
* Add "agent" example: https://fuzzygraph.com/s/f80ee268e6b6 
* Add updown/leftright arrows example: https://www.fuzzygraph.com/s/61db33bf619a
* Add sine convolution example: https://www.fuzzygraph.com/s/406a23a0070b
* Add sun example: https://www.fuzzygraph.com/s/26ca8c517e46
* Add Moire Cartesian ovals example: https://www.fuzzygraph.com/s/dbef5e03395e, https://www.fuzzygraph.com/s/7e02a9a44d73
* Add sun example: https://www.fuzzygraph.com/s/67ec9a2b4ef2
* Add orbit example: https://www.fuzzygraph.com/s/0166a5b975f1
* Add Sun, Earth and Moon orbit: https://www.fuzzygraph.com/s/6a0166c1f655
* Oscillating seed of life: https://fuzzygraph.com/s/a825c410e4eb
* Controls on grid/axis settings
* Reflecting boundaries
* Combine cymatics.art as FuzzyGraph / Cymatics
