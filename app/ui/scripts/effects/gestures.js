// How each activity symbol moves when it is marked. A symbol is cut into parts that move on their own:
// the steam leaves the cup, the blades cut and the lines of a page write themselves. Everything is
// measured in the 256 units of the drawing. An area is a rectangle (x, y, width, height), a polygon
// or a path, and "all" is the whole symbol.
const gestures = (() => {
  // Moves away from rest and back to it, or to a shape that looks the same as rest.
  const part = (area, origin, shapes, { to = "none", ...options } = {}) => ({
    area,
    origin,
    frames: { transform: ["none", ...shapes, to] },
    ...options,
  });
  const all = (origin, shapes, options) => part("all", origin, shapes, options);
  // Arrives from somewhere else.
  const enter = (area, origin, shape, at = 0, duration = 380) => ({
    area,
    origin,
    frames: { transform: [shape, "none"], opacity: [0, 1, 1] },
    at,
    duration,
    easing: "cubic-bezier(0.3, 1.4, 0.5, 1)",
  });
  // Details inside the drawing. The solid style shows them as openings, so there they are uncovered.
  const write = (area, side, at = 0, duration = 300) => ({ area, side, at, duration });
  const press = (area, at = 0, duration = 260, times = 1) => ({
    area,
    side: "center",
    at,
    duration: duration * times,
    times,
  });
  // Drawn only while the symbol moves.
  const shape = (path, origin, shapes, options) => ({
    path,
    origin,
    frames: { transform: shapes, opacity: [0, 1, 1, 0] },
    ...options,
  });
  const line = (path, at = 0, duration = 420, width = 16) => ({
    path,
    width,
    at,
    duration,
    run: true,
  });

  const quick = { duration: 700 };
  const slow = { duration: 1000 };

  return {
    // Estudos
    "graduation-cap": [
      part(
        [-6, 96, 128, 18, 262, 96, 128, 172],
        [128, 96],
        ["translateY(-44px) rotate(-9deg)", "translateY(-30px) rotate(6deg)", "translateY(5px)"],
      ),
      part(
        [174, 150, 22, 104],
        [184, 130],
        [
          "translateY(-40px) rotate(-34deg)",
          "translateY(-28px) rotate(30deg)",
          "translateY(5px) rotate(-22deg)",
          "rotate(12deg)",
        ],
      ),
    ],
    notebook: [
      part(
        [90, 16, 150, 224],
        [90, 128],
        ["scaleX(0.55) skewY(-16deg)", "scaleX(0.06) skewY(-22deg)"],
        {
          duration: 620,
        },
      ),
      shape(
        "M90 40H216V216H90",
        [90, 128],
        ["scaleX(0.06) skewY(-22deg)", "scaleX(-0.35) skewY(16deg)", "scaleX(-0.6)"],
        { at: 300, duration: 480 },
      ),
    ],
    pencil: [
      all(
        [36, 220],
        [
          "translate(20px, -8px) rotate(6deg)",
          "translate(44px, 6px) rotate(-4deg)",
          "translate(70px, -8px) rotate(6deg)",
          "translate(96px, 4px)",
          "translate(50px, -34px) rotate(-6deg)",
        ],
        slow,
      ),
      { ...line("M30 240q13-20 26 0t26 0 26 0 26 0 26 0", 60, 1000), still: true },
    ],
    student: [
      part(
        [14, 60, 128, 14, 242, 60, 128, 110, 46, 84, 46, 158, 18, 158, 18, 72],
        [220, 70],
        [
          "translateY(-26px) rotate(16deg)",
          "translateY(-34px) rotate(22deg)",
          "translateY(-26px) rotate(16deg)",
          "translateY(4px)",
        ],
      ),
    ],
    exam: [
      write([52, 80, 84, 92], "left", 0, 360),
      write([137, 88, 70, 76], "top", 380, 240),
      line("M236 60l24-20", 600, 340),
      line("M240 90h30", 640, 340),
      line("M206 34l8-28", 560, 340),
    ],
    calculator: [
      press([72, 132, 32, 32], 0),
      press([152, 172, 32, 32], 150),
      press([112, 132, 32, 32], 300),
      press([72, 172, 32, 32], 450),
      press([152, 132, 32, 32], 600),
      { ...line("M100 86h56", 120, 860, 14), still: true },
    ],
    brain: [
      part(
        [0, 0, 128, 256],
        [60, 128],
        ["translateX(-15px) rotate(-5deg)", "none", "translateX(-9px)"],
      ),
      part(
        [128, 0, 128, 256],
        [196, 128],
        ["translateX(15px) rotate(5deg)", "none", "translateX(9px)"],
      ),
      line("M128 100l-16 26h32l-16 28", 40, 620, 12),
      line("M40 24 22 4", 160),
      line("M216 24l18-20", 220),
      line("M128 14v-28", 190),
    ],
    "chalkboard-teacher": [
      enter([48, 66, 158, 37], [54, 84], "scaleX(0)", 0, 380),
      enter([148, 103, 58, 85], [176, 103], "scaleY(0)", 340, 320),
      line("M20 20 4 0", 520),
      line("M236 20l16-20", 580),
    ],

    // Leitura
    "book-open": [
      shape(
        "M128 60C140 50 160 48 232 48V196C160 196 140 198 128 210",
        [128, 128],
        ["none", "scaleX(0.5) skewY(-18deg)", "scaleX(-0.5) skewY(18deg)", "scaleX(-1)"],
        { duration: 640 },
      ),
      shape(
        "M128 60C140 50 160 48 232 48V196C160 196 140 198 128 210",
        [128, 128],
        ["none", "scaleX(0.5) skewY(-18deg)", "scaleX(-0.5) skewY(18deg)", "scaleX(-1)"],
        { at: 260, duration: 640 },
      ),
    ],
    books: [
      part(
        [112, 28, 206, 14, 244, 210, 150, 234],
        [186, 222],
        ["rotate(13deg)", "rotate(13deg)", "rotate(-4deg)"],
        {
          duration: 900,
        },
      ),
      part(
        [16, 26, 95, 206],
        [64, 230],
        ["translateY(-46px)", "translateY(-46px) rotate(-5deg)", "translateY(4px)"],
        {
          duration: 900,
        },
      ),
    ],
    bookmark: [
      all([128, 30], ["translateY(-90px)", "translateY(14px)", "translateY(-5px)"], {
        duration: 760,
      }),
      { ...line("M20 34H236", 120, 620), still: true },
    ],
    newspaper: [
      enter([4, 70, 42, 150], [46, 200], "scaleX(0) rotate(-20deg)", 0, 360),
      write([86, 100, 106, 24], "left", 260),
      write([86, 132, 106, 24], "left", 480),
    ],
    eyeglasses: [
      part([18, 28, 58, 84], [32, 112], ["scaleY(0.08)", "scaleY(0.08)", "scaleY(1.08)"]),
      part([180, 28, 58, 84], [224, 112], ["scaleY(0.08)", "scaleY(0.08)", "scaleY(1.08)"], {
        at: 90,
      }),
      line("M232 118l22-20", 720, 360),
      line("M206 102l4-28", 680, 360),
    ],
    article: [
      write([72, 86, 120, 20], "left", 0),
      write([72, 118, 120, 20], "left", 220),
      write([72, 150, 120, 20], "left", 440),
    ],
    chats: [
      enter([16, 24, 192, 24, 192, 160, 76, 160, 28, 194, 16, 194], [32, 184], "scale(0)", 0, 420),
      enter(
        [193, 70, 246, 70, 246, 244, 62, 244, 62, 161, 193, 161],
        [224, 230],
        "scale(0)",
        320,
        420,
      ),
    ],
    "book-bookmark": [
      write([100, 40, 84, 98], "top", 120, 460),
      part([100, -8, 84, 32], [142, 24], ["translateY(-10px)"], { duration: 400 }),
      line("M120 14V-14", 0, 360),
      line("M164 14V-14", 60, 360),
    ],

    // Criatividade
    "paint-brush": [
      all([236, 20], ["rotate(-13deg)", "rotate(9deg)", "rotate(-10deg)", "rotate(4deg)"], slow),
      { ...line("M-8 214C30 258 90 262 150 246", 120, 900, 26), still: true },
    ],
    palette: [
      press([68, 84, 32, 32], 0),
      press([112, 60, 32, 32], 140),
      press([156, 84, 32, 32], 280),
      press([68, 140, 32, 32], 420),
      shape(
        "M214 40a16 16 0 1 0 .1 0Z",
        [214, 56],
        ["scale(0)", "translate(20px, -34px)", "translate(30px, 6px) scale(0.6)"],
        {
          solid: true,
          at: 300,
          duration: 560,
        },
      ),
      shape(
        "M190 20a11 11 0 1 0 .1 0Z",
        [190, 31],
        ["scale(0)", "translate(6px, -40px)", "translate(12px, -8px) scale(0.5)"],
        {
          solid: true,
          at: 400,
          duration: 560,
        },
      ),
    ],
    "pen-nib": [
      all(
        [32, 224],
        [
          "rotate(-12deg)",
          "translate(26px, 6px) rotate(6deg)",
          "translate(60px, -4px) rotate(-8deg)",
          "translate(92px, 4px) rotate(4deg)",
        ],
        slow,
      ),
      {
        ...line("M30 236c26-44 50-40 40-10s-30 24-14 4 60-34 66-10 30 14 50 6", 60, 1000, 12),
        still: true,
      },
    ],
    camera: [
      press([84, 88, 88, 88], 60, 320),
      line("M128 24V-10", 260, 380),
      line("M72 32 50 4", 260, 380),
      line("M184 32l22-28", 260, 380),
      line("M30 52 4 34", 290, 380),
      line("M226 52l26-18", 290, 380),
    ],
    scissors: [
      part(
        [0, 0, 132, 0, 132, 126, 256, 126, 256, 256, 132, 256, 132, 126, 0, 126],
        [132, 126],
        ["rotate(-26deg)", "rotate(5deg)", "rotate(-26deg)", "rotate(5deg)"],
      ),
      part(
        [132, 0, 256, 0, 256, 126, 132, 126, 132, 256, 0, 256, 0, 126, 132, 126],
        [132, 126],
        ["rotate(26deg)", "rotate(-5deg)", "rotate(26deg)", "rotate(-5deg)"],
      ),
    ],
    "music-notes": [
      all([128, 220], ["rotate(-8deg)", "rotate(8deg)", "rotate(-5deg)"], slow),
      shape(
        "M44 78V30l26-8M44 78a13 13 0 1 1-26 0 13 13 0 1 1 26 0",
        [44, 60],
        [
          "translateY(30px) scale(0.6)",
          "translate(-14px, -8px) rotate(-14deg)",
          "translate(4px, -50px) rotate(12deg)",
        ],
        { width: 13, duration: 900 },
      ),
      shape(
        "M246 92V44l22-6M246 92a12 12 0 1 1-24 0 12 12 0 1 1 24 0",
        [240, 70],
        [
          "translateY(30px) scale(0.6)",
          "translate(10px, -14px) rotate(12deg)",
          "translate(-4px, -62px) rotate(-12deg)",
        ],
        { width: 13, at: 200, duration: 900 },
      ),
    ],
    "film-strip": [
      { area: [32, 56, 192, 16], roll: -192, duration: 1000 },
      { area: [32, 184, 192, 16], roll: -192, duration: 1000 },
    ],
    lightbulb: [
      all([128, 200], [], { opacity: [1, 0.25, 1, 0.35, 1], duration: 420 }),
      line("M128 2V-26", 360, 460),
      line("M42 32 22 12", 390, 460),
      line("M214 32l20-20", 390, 460),
      line("M18 110H-10", 420, 460),
      line("M238 110h28", 420, 460),
    ],

    // Carreira
    briefcase: [
      press([98, 100, 60, 24], 0, 260),
      part(
        [72, 14, 112, 41],
        [128, 56],
        ["translateY(-24px)", "translateY(-24px)", "none", "translateY(-6px)"],
        { at: 200 },
      ),
      shape(
        "M84 60V8h88v52M106 34h44",
        [128, 60],
        ["translateY(50px)", "translateY(-14px)", "translateY(-14px)", "translateY(50px)"],
        { behind: true, at: 180, duration: 860, width: 13 },
      ),
    ],
    "magnifying-glass": [
      all(
        [112, 112],
        [
          "translate(-26px, -10px)",
          "translate(4px, -34px)",
          "translate(34px, -8px)",
          "translate(12px, 20px)",
        ],
        slow,
      ),
      { ...line("M66 112a46 46 0 0 1 46-46", 140, 480, 14), inside: true },
      { ...line("M158 112a46 46 0 0 1-46 46", 520, 480, 14), inside: true },
    ],
    "file-text": [
      enter([148, 18, 218, 92, 148, 92], [148, 92], "scale(0)", 0, 340),
      write([84, 125, 92, 22], "left", 240),
      write([84, 157, 92, 22], "left", 460),
    ],
    "chart-line-up": [
      write([42, 54, 176, 124], "left", 0, 760),
      line("M222 30l24-24", 700, 380),
      line("M196 26V-4", 740, 380),
      line("M232 58h30", 740, 380),
    ],
    handshake: [
      part(
        [-10, 0, 144, 256],
        [4, 110],
        ["rotate(8deg)", "rotate(-7deg)", "rotate(7deg)", "rotate(-4deg)"],
      ),
      part(
        [122, 0, 144, 256],
        [252, 110],
        ["rotate(-8deg)", "rotate(7deg)", "rotate(-7deg)", "rotate(4deg)"],
      ),
      line("M128 34V8", 620, 380),
      line("M88 36 74 14", 650, 380),
      line("M168 36l14-22", 650, 380),
    ],
    "users-three": [
      enter(
        [-4, 40, 108, 40, 108, 92, 74, 120, 74, 164, -4, 164],
        [100, 130],
        "translate(56px, 24px) scale(0.5)",
        160,
        460,
      ),
      enter(
        [260, 40, 148, 40, 148, 92, 182, 120, 182, 164, 260, 164],
        [156, 130],
        "translate(-56px, 24px) scale(0.5)",
        340,
        460,
      ),
    ],
    "presentation-chart": [
      write([86, 108, 21, 46], "bottom", 0),
      write([118, 90, 21, 64], "bottom", 180),
      write([150, 74, 21, 80], "bottom", 360, 380),
      line("M196 62l20-18", 700, 340),
    ],
    envelope: [
      part(
        [28, 46, 228, 46, 128, 158],
        [128, 56],
        ["scaleY(-0.8)", "scaleY(-0.8)", "scaleY(-0.8)"],
      ),
      shape(
        "M80 108V22h96v86M104 50h48M104 78h30",
        [128, 100],
        ["translateY(40px)", "translateY(-30px)", "translateY(-30px)", "translateY(40px)"],
        { behind: true, at: 120, duration: 760, width: 13 },
      ),
    ],

    // Lazer
    "game-controller": [
      press([62, 78, 54, 52], 0, 220),
      press([142, 92, 48, 24], 220, 220, 2),
      all([128, 140], ["rotate(-9deg)", "rotate(-9deg)", "rotate(9deg)", "rotate(6deg)"], {
        duration: 760,
      }),
      line("M44 34 24 12", 560, 360),
      line("M212 34l20-22", 600, 360),
    ],
    headphones: [
      part(
        [18, 114, 74, 100],
        [24, 164],
        ["scaleX(1.2)", "none", "scaleX(1.2)", "none", "scaleX(1.1)"],
        slow,
      ),
      part(
        [164, 114, 74, 100],
        [232, 164],
        ["scaleX(1.2)", "none", "scaleX(1.2)", "none", "scaleX(1.1)"],
        slow,
      ),
      shape(
        "M108 136v56",
        [108, 164],
        ["scaleY(0.2)", "none", "scaleY(0.3)", "scaleY(0.9)", "scaleY(0.2)"],
        slow,
      ),
      shape(
        "M128 120v88",
        [128, 164],
        ["scaleY(0.6)", "scaleY(0.2)", "none", "scaleY(0.4)", "scaleY(0.8)"],
        slow,
      ),
      shape(
        "M148 136v56",
        [148, 164],
        ["scaleY(0.2)", "scaleY(0.9)", "scaleY(0.4)", "none", "scaleY(0.2)"],
        slow,
      ),
    ],
    "soccer-ball": [
      all(
        [128, 128],
        [
          "translateY(-110px) rotate(170deg)",
          "translateY(12px) rotate(260deg)",
          "translateY(-34px) rotate(320deg)",
        ],
        { to: "rotate(360deg)", duration: 1050 },
      ),
      shape("M72 256H184", [128, 256], ["none", "scaleX(0.3)", "none", "scaleX(0.6)", "none"], {
        duration: 1050,
        width: 12,
      }),
    ],
    bicycle: [
      {
        area: "all",
        origin: [128, 128],
        frames: {
          transform: [
            "none",
            "translateX(-22px)",
            "translateX(170px)",
            "translateX(-190px)",
            "translateX(14px)",
            "none",
          ],
          opacity: [1, 1, 0, 0, 1, 1],
        },
        duration: 1100,
      },
      line("M-6 100h-50", 180, 420),
      line("M10 140h-60", 230, 420),
      line("M-14 60h-40", 260, 420),
    ],
    mountains: [
      enter([130, 18, 68, 66], [164, 52], "translate(-46px, 120px)", 0, 760),
      line("M164 0v-24", 700, 380),
      line("M214 52h26", 740, 380),
      line("M200 16l18-18", 720, 380),
    ],
    airplane: [
      {
        area: "all",
        origin: [128, 128],
        frames: {
          transform: [
            "none",
            "translateY(20px)",
            "translateY(-190px) scale(0.7)",
            "translateY(190px) scale(0.7)",
            "translateY(-12px)",
            "none",
          ],
          opacity: [1, 1, 0, 0, 1, 1],
        },
        duration: 1150,
      },
      line("M100 230v60", 200, 380),
      line("M156 230v60", 240, 380),
      line("M128 180v90", 220, 380),
    ],
    tent: [
      shape("M80 70 128 186H80Z", [80, 128], ["scaleX(0)", "none", "none", "scaleX(0)"], {
        solid: true,
        opacity: [1, 1],
        duration: 900,
      }),
      shape("M64 70 16 186H64Z", [64, 128], ["scaleX(0)", "none", "none", "scaleX(0)"], {
        solid: true,
        opacity: [1, 1],
        at: 60,
        duration: 900,
      }),
      shape(
        "M214 0l6 16 16 6-16 6-6 16-6-16-16-6 16-6Z",
        [214, 22],
        ["scale(0)", "none", "scale(0.6)", "none", "scale(0)"],
        { solid: true, at: 200, duration: 900 },
      ),
      shape(
        "M160-14l4 11 11 4-11 4-4 11-4-11-11-4 11-4Z",
        [160, 1],
        ["scale(0)", "none", "scale(0.6)", "none", "scale(0)"],
        { solid: true, at: 380, duration: 760 },
      ),
    ],
    "puzzle-piece": [
      shape(
        "M290 60H214V108a30 30 0 1 0 0 60V216H290",
        [240, 128],
        ["translateX(90px)", "none", "none", "none"],
        { duration: 900 },
      ),
      all([128, 128], ["none", "none", "translateX(-10px)"], { duration: 760 }),
      line("M214 34V6", 420, 360),
      line("M180 36 168 12", 440, 360),
    ],

    // Tecnologia
    stack: [
      enter(
        [14, 160, 30, 160, 128, 216, 226, 160, 242, 160, 242, 192, 128, 252, 14, 192],
        [128, 200],
        "translateY(-90px)",
        0,
      ),
      enter(
        [14, 112, 30, 112, 128, 168, 226, 112, 242, 112, 242, 144, 128, 204, 14, 144],
        [128, 150],
        "translateY(-90px)",
        180,
      ),
      enter([4, 80, 128, 0, 252, 80, 128, 156], [128, 80], "translateY(-90px)", 360),
    ],
    "terminal-window": [
      write([68, 80, 138, 80, 138, 140, 124, 150, 110, 176, 68, 176], "left", 0, 260),
      press([126, 150, 66, 22], 260, 280, 3),
    ],
    desktop: [
      enter([41, 57, 174, 90], [128, 102], "scaleY(0.03)", 260, 420),
      { ...line("M52 102H204", 0, 460, 10), still: true },
      line("M20 20 2 2", 560, 360),
      line("M236 20l18-18", 560, 360),
    ],
    code: {
      outline: [
        part([-4, 72, 80, 112], [40, 128], ["translateX(-24px)", "translateX(4px)"], quick),
        part([180, 72, 80, 112], [216, 128], ["translateX(24px)", "translateX(-4px)"], quick),
        write([84, 24, 88, 208], "bottom", 120, 420),
      ],
      solid: [
        write([44, 84, 58, 88], "right", 0, 240),
        write([102, 60, 52, 136], "bottom", 220, 280),
        write([154, 84, 60, 88], "left", 480, 240),
      ],
    },
    "hard-drives": [
      press([166, 66, 28, 28], 0, 200, 5),
      part(
        [20, 134, 216, 92],
        [128, 176],
        ["translateX(56px)", "translateX(56px)", "translateX(-6px)"],
        {
          duration: 1000,
        },
      ),
      line("M20 160h-30", 640, 340),
      line("M20 192h-44", 680, 340),
    ],
    circuitry: {
      outline: [
        write([76, 49, 24, 94], "top", 0, 340),
        press([60, 144, 56, 56], 320, 320),
        write([130, 49, 30, 36], "top", 200, 240),
        press([142, 86, 54, 52], 460, 320),
      ],
      solid: [
        write([68, 35, 24, 115], "top", 0, 340),
        press([54, 150, 50, 50], 320, 320),
        write([134, 35, 22, 43], "top", 200, 240),
        press([150, 78, 50, 50], 460, 320),
      ],
    },
    "wifi-high": [
      {
        area: "M0 262V170Q128 130 256 170V262Z",
        origin: [128, 220],
        frames: { opacity: [0.15, 1, 1, 0.15, 1, 1, 1] },
        duration: 1100,
      },
      {
        area: "M0 170Q128 130 256 170V112Q128 72 0 112Z",
        origin: [128, 220],
        frames: { opacity: [0.15, 0.15, 1, 0.15, 0.15, 1, 1] },
        duration: 1100,
      },
      {
        area: "M0 112Q128 72 256 112V0H0Z",
        origin: [128, 220],
        frames: { opacity: [0.15, 0.15, 0.15, 1, 0.15, 0.15, 1] },
        duration: 1100,
      },
    ],
    database: [
      enter(
        "M16 140C16 172 66 188 128 188S240 172 240 140V250H16Z",
        [128, 200],
        "translateY(-90px)",
        0,
      ),
      enter(
        "M16 92C16 124 66 140 128 140S240 124 240 92V140C240 172 190 188 128 188S16 172 16 140Z",
        [128, 150],
        "translateY(-90px)",
        180,
      ),
      enter(
        "M16 0H240V92C240 124 190 140 128 140S16 124 16 92Z",
        [128, 80],
        "translateY(-90px)",
        360,
      ),
    ],

    // Rotina
    drop: [
      {
        area: "all",
        origin: [128, 232],
        frames: {
          transform: [
            "translateY(-190px) scale(0.7, 1.1)",
            "none",
            "scale(1.2, 0.74)",
            "scale(0.94, 1.08)",
            "none",
          ],
          opacity: [0, 1, 1, 1, 1],
        },
        duration: 860,
      },
      shape(
        "M58 246a70 15 0 1 0 140 0 70 15 0 1 0-140 0Z",
        [128, 246],
        ["scale(0.4)", "scale(1.1)", "scale(1.7)"],
        { at: 200, duration: 700, width: 12 },
      ),
      line("M44 214 14 190", 230, 420),
      line("M212 214l30-24", 230, 420),
    ],
    coffee: [78, 110, 142].map((x, index) => ({
      area: [x, 8, 20, 60],
      origin: [x + 10, 64],
      frames: {
        transform: [
          "none",
          "translateY(-46px) skewX(14deg)",
          "translateY(30px) scaleY(0.2)",
          "translateY(-6px) skewX(-14deg)",
          "translateY(-46px) skewX(14deg)",
          "translateY(30px) scaleY(0.2)",
          "none",
        ],
        opacity: [1, 0, 0, 1, 0, 0, 1],
      },
      at: index * 110,
      duration: 1300,
    })),
    plant: [
      enter(
        [-4, 72, 113, 72, 113, 158, 98, 184, -4, 184],
        [116, 186],
        "scale(0) rotate(50deg)",
        0,
        520,
      ),
      enter(
        [114, 28, 260, 28, 260, 176, 152, 176, 114, 152],
        [130, 172],
        "scale(0) rotate(-50deg)",
        240,
        560,
      ),
    ],
    "sneaker-move": [
      part(
        [18, 112, 18, 90, 118, 4, 260, 150, 260, 226, 134, 226],
        [226, 210],
        [
          "rotate(24deg)",
          "translate(16px, -34px) rotate(-10deg)",
          "translate(6px, 0)",
          "rotate(14deg)",
        ],
      ),
      ...[
        [20, 164, 62, 23],
        [34, 196, 82, 24],
      ].map((area, index) => ({
        area,
        origin: [60, 190],
        frames: {
          transform: ["none", "translateX(-60px)", "translateX(50px) scaleX(0.2)", "none"],
          opacity: [1, 0, 0, 1],
        },
        at: index * 90,
        duration: 760,
      })),
    ],
    barbell: [
      all(
        [128, 128],
        [
          "translateY(20px)",
          "translateY(-56px)",
          "translateY(-52px)",
          "translateY(-56px)",
          "translateY(8px)",
        ],
        { duration: 1150 },
      ),
      part(
        [-10, 0, 142, 256],
        [128, 128],
        ["rotate(3deg)", "rotate(-8deg)", "rotate(4deg)", "rotate(-3deg)", "rotate(5deg)"],
        { duration: 1150 },
      ),
      part(
        [124, 0, 142, 256],
        [128, 128],
        ["rotate(-3deg)", "rotate(8deg)", "rotate(-4deg)", "rotate(3deg)", "rotate(-5deg)"],
        { duration: 1150 },
      ),
    ],
    basket: [
      shape(
        "M104 60a22 22 0 1 0 .1 0Z",
        [104, 82],
        ["translateY(-130px)", "translateY(-60px)", "translateY(24px)"],
        { solid: true, behind: true, duration: 460 },
      ),
      shape(
        "M136 50h40v40h-40Z",
        [156, 70],
        [
          "translateY(-130px) rotate(-40deg)",
          "translateY(-60px)",
          "translateY(24px) rotate(30deg)",
        ],
        { solid: true, behind: true, at: 260, duration: 460 },
      ),
      part(
        [-4, 80, 264, 150],
        [128, 220],
        ["none", "scale(1.05, 0.9)", "none", "scale(1.05, 0.9)"],
        { duration: 900 },
      ),
      part([60, 6, 136, 73], [128, 80], ["rotate(-9deg)", "rotate(9deg)", "rotate(-5deg)"], {
        duration: 900,
      }),
    ],
    moon: [
      all([128, 128], ["rotate(-16deg)", "rotate(8deg)"], { duration: 1200 }),
      shape(
        "M190 30l9 23 23 9-23 9-9 23-9-23-23-9 23-9Z",
        [190, 62],
        ["scale(0) rotate(-40deg)", "none", "scale(0.6)", "scale(1.1)", "scale(0)"],
        { solid: true, at: 100, duration: 1000 },
      ),
      shape(
        "M236 98l6 15 15 6-15 6-6 15-6-15-15-6 15-6Z",
        [236, 119],
        ["scale(0) rotate(-40deg)", "none", "scale(0.6)", "scale(1.1)", "scale(0)"],
        { solid: true, at: 300, duration: 900 },
      ),
      shape(
        "M146-6l5 13 13 5-13 5-5 13-5-13-13-5 13-5Z",
        [146, 12],
        ["scale(0) rotate(-40deg)", "none", "scale(0.6)", "scale(1.1)", "scale(0)"],
        { solid: true, at: 440, duration: 760 },
      ),
    ],
    heart: [
      all([128, 140], ["scale(1.16)", "none", "scale(1.22)", "none"], { duration: 900 }),
      ...[
        [36, 40, 0],
        [214, 30, 180],
        [128, 14, 340],
      ].map(([x, y, at]) =>
        shape(
          `M${x} ${y + 16}c-12-8-20-14-20-23a10 10 0 0 1 20-3 10 10 0 0 1 20 3c0 9-8 15-20 23Z`,
          [x, y],
          ["translateY(40px) scale(0.3)", "none", "translateY(-46px) scale(0.8)"],
          { solid: true, at, duration: 760 },
        ),
      ),
    ],
    "list-checks": {
      outline: [40, 104, 168].flatMap((y, index) => [
        write([28, y, 74, 54], "left", index * 260, 220),
        write([114, y + 12, 114, 24], "left", index * 260 + 120, 220),
      ]),
      solid: [64, 130].flatMap((y, index) => [
        write([46, y, 78, 56], "left", index * 380, 260),
        write([130, y + 19, 78, 24], "left", index * 380 + 180, 240),
      ]),
    },
    folder: [
      shape(
        "M68 120V28h120v92M94 60h68",
        [128, 100],
        ["translateY(70px)", "translateY(-16px)", "translateY(-16px)", "translateY(70px)"],
        { behind: true, at: 80, duration: 900, width: 13 },
      ),
      part(
        [16, 72, 224, 156],
        [128, 216],
        [
          "scaleY(0.72) skewX(-12deg)",
          "scaleY(0.72) skewX(-12deg)",
          "scaleY(0.72) skewX(-12deg)",
          "scaleY(1.03)",
        ],
        { duration: 1000 },
      ),
    ],
    sun: [
      part(
        "M-20-20H276V276H-20ZM128 54a74 74 0 1 0 .1 0Z",
        [128, 128],
        ["rotate(30deg) scale(0.62)", "rotate(80deg) scale(1.16)"],
        { to: "rotate(90deg)", duration: 1000 },
      ),
    ],
    house: [
      shape(
        "M104 158h48v66h-48Z",
        [104, 190],
        ["none", "none", "scaleX(0.1) skewY(-14deg)", "scaleX(0)"],
        { solid: true, opacity: [1, 1], duration: 800 },
      ),
      shape(
        "M196 34a13 13 0 1 0 .1 0Z",
        [196, 47],
        ["translateY(26px) scale(0.3)", "none", "translate(12px, -40px) scale(1.4)"],
        { solid: true, behind: true, at: 100, duration: 800 },
      ),
      shape(
        "M200 30a11 11 0 1 0 .1 0Z",
        [200, 41],
        ["translateY(26px) scale(0.3)", "none", "translate(20px, -36px) scale(1.5)"],
        { solid: true, behind: true, at: 400, duration: 800 },
      ),
    ],
  };
})();

let playedGestures = 0;

function areaPath(area) {
  if (typeof area === "string") {
    return area;
  }
  if (area.length === 4) {
    const [x, y, width, height] = area;
    return `M${x} ${y}h${width}v${height}h${-width}Z`;
  }
  return `M${area.join(" ")}Z`;
}

// The frames of a detail that writes itself or is pressed. In the solid style a cover of the same
// color moves over the opening; in the others the detail itself does.
function detailMotion({ area, side, times }, solid) {
  const xs = area.length === 4 ? [area[0], area[0] + area[2]] : area.filter((_, i) => i % 2 === 0);
  const ys = area.length === 4 ? [area[1], area[1] + area[3]] : area.filter((_, i) => i % 2);
  const [left, right, top, bottom] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const middle = [(left + right) / 2, (top + bottom) / 2];
  if (side === "center") {
    const [rest, pressed] = solid ? ["scale(0)", "none"] : ["none", "scale(0.3)"];
    const shapes = Array.from({ length: times }, () => [pressed, rest]);
    return { origin: middle, frames: { transform: [rest, ...shapes.flat()] } };
  }
  const start = {
    left: [left, middle[1]],
    right: [right, middle[1]],
    top: [middle[0], top],
    bottom: [middle[0], bottom],
  };
  const opposite = { left: "right", right: "left", top: "bottom", bottom: "top" };
  const flat = side === "left" || side === "right" ? "scaleX(0)" : "scaleY(0)";
  return solid
    ? { origin: start[opposite[side]], frames: { transform: ["none", flat] } }
    : { origin: start[side], frames: { transform: [flat, "none"] } };
}

// Lines run along their path, or stay until the end and fade.
function lineFrames(still) {
  return {
    strokeDashoffset: still ? [1, 0, 0] : [1, 0, -1],
    opacity: still ? [0, 1, 1, 1, 0] : [0, 1, 1, 0],
  };
}

function gestureStep(step, index, source, solid, id) {
  const mark = `data-step="${index}"`;
  if (step.path) {
    const paint = step.solid
      ? ""
      : `fill="none" stroke="currentColor" stroke-width="${step.width ?? 16}"
        stroke-linecap="round" stroke-linejoin="round"`;
    const run = step.run ? 'pathLength="1" stroke-dasharray="1"' : "";
    return `<path ${mark} d="${step.path}" ${paint} ${run}/>`;
  }
  if (step.side && solid) {
    return `<path ${mark} d="${areaPath(step.area)}" stroke="currentColor" stroke-width="6"/>`;
  }
  const piece = `<g clip-path="url(#${id}-${index})">${source}</g>`;
  if (step.roll) {
    // A second copy follows the first, so the window never empties.
    return `<g clip-path="url(#${id}-${index})"><g ${mark}>${piece}
      <g transform="translate(${step.area[2]})">${piece}</g></g></g>`;
  }
  return `<g ${mark}>${piece}</g>`;
}

function clip(id, area) {
  return `<clipPath id="${id}"><path clip-rule="evenodd" d="${areaPath(area)}"/></clipPath>`;
}

// What is left of the drawing without the parts. The small margin leaves no thin edge behind.
function withoutParts(id, areas) {
  const holes = areas.map((area) => `<path fill-rule="evenodd" d="${areaPath(area)}"/>`);
  return `<mask id="${id}" maskUnits="userSpaceOnUse" x="-256" y="-256" width="768" height="768">
    <path fill="#fff" d="M-256-256H512V512H-256Z"/>
    <g fill="#000" stroke="#000" stroke-width="2">${holes.join("")}</g></mask>`;
}

function playGesture(symbol) {
  if (calm.matches) {
    return;
  }
  const { gesture } = symbol.dataset;
  const weight = ["regular", "fill"].find((name) => symbol.classList.contains(name)) ?? "duotone";
  const solid = weight === "fill";
  const drawing = symbol.querySelector("svg");
  const source = activityPaths[gesture][weight];
  // The pale layer of a duotone symbol stays when only a line on it moves.
  const split = weight === "duotone" ? source.indexOf("/>") + 2 : 0;
  const [tint, lines] = [source.slice(0, split), source.slice(split)];
  const steps = gestures[gesture][solid ? "solid" : "outline"] ?? gestures[gesture];
  playedGestures += 1;
  const id = `gesture-${playedGestures}`;

  const cuts = steps.map(({ area, side }) => Boolean(area) && area !== "all" && !(side && solid));
  const moved = steps.filter(({ side }, index) => cuts[index] && !side).map(({ area }) => area);
  const cut = steps.filter((_, index) => cuts[index]).map(({ area }) => area);
  const clips = steps.map(({ area }, index) => (cuts[index] ? clip(`${id}-${index}`, area) : ""));
  const draw = (belongs) =>
    steps
      .map((step, index) =>
        step.area !== "all" && belongs(step)
          ? gestureStep(step, index, step.side ? lines : source, solid, id)
          : "",
      )
      .join("");
  const whole = steps.findIndex(({ area }) => area === "all");
  drawing.innerHTML = `<defs>${withoutParts(`${id}-tint`, moved)}
      ${withoutParts(`${id}-rest`, cut)}${clips.join("")}</defs>
    ${draw((step) => step.path && step.behind)}
    <g data-step="${whole}">
      <g mask="url(#${id}-tint)">${tint}</g><g mask="url(#${id}-rest)">${lines}</g>
      ${draw((step) => step.area || step.inside)}</g>
    ${draw((step) => step.path && !step.behind && !step.inside)}`;

  const animations = steps.map((step, index) => {
    const { origin, frames } = step.side
      ? detailMotion(step, solid)
      : { origin: step.origin ?? [0, 0], frames: step.frames };
    const target = drawing.querySelector(`[data-step="${index}"]`);
    target.style.transformOrigin = `${origin[0]}px ${origin[1]}px`;
    let motion = step.opacity ? { ...frames, opacity: step.opacity } : frames;
    if (step.run) {
      motion = lineFrames(step.still);
    } else if (step.roll) {
      motion = { transform: ["none", `translateX(${step.roll}px)`] };
    }
    return target.animate(motion, {
      duration: step.duration ?? 800,
      delay: step.at ?? 0,
      easing: step.easing ?? "ease-in-out",
      fill: "both",
    });
  });
  Promise.all(animations.map(({ finished }) => finished)).then(() => {
    // Unless a second press started another one.
    if (drawing.querySelector(`#${id}-rest`)) {
      drawing.innerHTML = source;
    }
  });
}
