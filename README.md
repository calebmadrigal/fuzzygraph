# fuzzygraph

<https://fuzzygraph.com>. Graphs where equations are not only exactly true, but close to true. Instead of black lines on a white background, this creates beautiful gradients.

# Features

- Visualizes graphs as colorful gradients, with weighted equation rows and Multiply, Overlay, Intersection, and Addition combine modes.
- Under **View Controls**, switch Render Mode from Continuous to Square Tiles, Hexagon Tiles, or Triangle Tiles to sample the graph on a discrete grid. Customize the tile size, gap, rotation, and X/Y offset. Sizes, gaps, and offsets use rendered pixels (squares and equilateral triangles use their side length, and hexagons use their flat-to-flat width); the grid stays fixed relative to the view when the graph is panned or zoomed.
- Choose **Dither** in Render Mode for ordered dithering, or **Grain** for brightness texture. Adjust pattern size in rendered pixels. Animate Dither strength or Grain amount from the Animate section.
- FuzzyGraph is a [Single-File Web App](https://gods.art/articles/single_file_web_apps.html) - a single fully self-contained HTML file (with no external dependencies) which can downloaded and run offline
- Install the hosted FuzzyGraph app from a compatible browser on desktop or mobile. Open it once online to cache the app for offline use.
- No sign-ups, cookies, or analytics.
- Saves images with equation and graph configuration (including pan, zoom, color map, etc) embedded in the saved PNG file such that images exported fom FuzzyGraph can be opened (which loads the config from the PNG image metadata).
- Save as **Video** to export one animation or all animations at the selected resolution and frame rate.
- Save as **HTML (Full app)** to download an offline copy that opens with the current equations, graph view, and settings.
- Share links (which embeds the graph config in url parameters)
- Each equation has a settings button for editing, enabling, weighting, smoothing, and removing it.
- Add a constant such as `a` in `y=ax^2` to get a slider below its equation. Edit its endpoints for exact bounds and use Play to animate with Ping Pong, Ping Pong Sine, Repeat, or Reverse Repeat. The Animate section lists equation tracks and lets you animate view and color settings, with independent steps and speed. Equations that share a variable are grouped under one slider. Play all starts the tracks together, and Pause all holds their current values.
- Enter a variable name for amplitude, frequency, or phase in the Digital Cymatics generator to animate that parameter after inserting the equation.
- Use the **Fractal** keyboard tab to add Mandelbrot or Julia as an equation. Orbit settings can use named animation variables. Quadratic fractals use the FuzzyGraph / Fractal GPU perturbation renderer at deep zoom, including in combined graphs and video exports. Edited evolution rules fall back to the CPU below direct GPU precision.
- Add **Zoom Flight** from Animate to record a pointer- or keyboard-steered zoom while other animations run. A recording can replay in the app, export as video, or be included in an offline HTML app with optional autoplay.
- Focus an equation to show the virtual keyboard with math keys, undo and redo, and generators for Digital Cymatics, Mandelbrot, and Julia.

Use `./do_build.sh` to build the current app and its versioned page `dist/v5.html`. The build copies the archived v4.6.4 app to `dist/v4.html`. Version 5 also reads older single-equation PNG files and share links.

Serve the complete `dist/` directory over HTTPS to support app installation and offline caching. For a local preview, use `./build_and_serve.sh` and open `http://localhost:8000`.

## Cloudflare hosting

The standard `dist/` build uses anonymous short links by default when served on `fuzzygraph.com` or `www.fuzzygraph.com` while online. Both hostnames route `POST /api/links` and `/s/*` to the Worker, and D1 stores the short codes and full graph URLs. Each new short link records its UTC creation time and the creator’s public IP address when available. These fields stay in D1. The full link is available on request and is used by default offline, in downloaded HTML copies, or if shortening fails.

Run `./run_local_with_cloudflare.sh` to build the hosted edition, apply the migrations to local D1, and open `http://127.0.0.1:8787`. Your `wrangler.jsonc` needs the `fuzzygraph_db` D1 binding and the `ASSETS` binding to `cloudflare/.assets/`. Workers Free includes D1 storage and request allowances sufficient for a small short-link service.

Apply production schema changes with `npx wrangler d1 migrations apply fuzzygraph --remote`. Deploy the backend with `npx wrangler deploy`. The hosted frontend assets are built with `node cloudflare/build-assets.mjs` and can be published through the site's existing deployment.

For local Worker tests, run `node --test tests/cloudflare.test.mjs` with Node 22.13 or newer.

# Roadmap

- [x] Backward compatibility for images and share links
- [x] New rendering math (v2.0.0)
- [x] Advanced mode
- [x] Digital Cymatics Equation Generator
- [x] Basic API
- [x] Shader-based rendering for speed (v3.0.0)
- [x] More precise pan and zoom controls
- [x] More control over color (v4.0.0)
- [x] Mandelbrot set (v4.2.0)
- [x] Julia set (v4.3.0)
- [x] Improved fractal rendering at deep zoom
- [x] Animation
- [ ] More transfer function controls

# Author

Caleb Madrigal (https://gods.art).

