# FuzzyGraph / Fractal

A single-file Mandelbrot and Julia explorer with an editable complex evolution rule, simultaneous parameter animations, and Zoom Flight.

Run `./do_build.sh` to install the locked dependencies, test, and bundle `dist/index.html`. The app runs directly from that file, including offline. Run `npm run dev` for Parcel’s development server or `npm run serve` to serve the production file.

The two presets set the orbit’s starting conditions and load `z^2 + c`. You can edit the rule, adjust the escape budget, and use the same color palettes as FuzzyGraph and Cymatics.art. Zoom Flight supports mouse steering and arrow keys or WASD. Animation tracks have independent cycle lengths, speeds, and play/pause controls. They can run during flight. At deep zoom, the Mandelbrot and Julia presets use WebGL perturbation with a shared high-precision reference orbit. Edited rules use CPU rendering when the ordinary WebGL path runs out of precision.

Choose **Record flight** in Animation to start continuous zoom and record the camera and ongoing animations. **Stop recording** ends the flight. Choose **Save flight** for a replayable HTML file or a video. A replayable file contains timing, camera position, zoom, rotation, and appearance data. It opens offline in the app with replay controls. The **Recorded flight (replayable HTML)** format preserves an active replay. In **Save → App (HTML)**, select **Include recorded flight** to embed the path and replay it from the beginning when the file opens. A regular app file resumes the animation tracks that were playing when saved.

Use **Save → Animation video** to render one or all parameter animations. Set video dimensions, duration, and frame rate in Save. Both flight and animation exports render every frame at the chosen dimensions, using the same precision-aware renderer as the live view. Click an animation slider's value to enter larger step counts and speeds.
