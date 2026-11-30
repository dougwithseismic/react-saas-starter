import assert from "node:assert/strict";
import test from "node:test";
import {
  embedErrors,
  embedLimits,
  htmlEmbedSandbox,
  mapEmbedSrc,
  mapInput,
  mapOpenHref,
  type PageComponentName,
  type PageContent,
  pageContentSchema,
  pageText,
  parseMapPlace,
  parseVideoUrl,
  starterPageContent,
  videoEmbedSrc,
  videoInput,
  videoPoster,
} from "@repo/contracts";

const yt = "dQw4w9WgXcQ";
const loom = "0123456789abcdef0123456789abcdef";

test("video links from YouTube, Vimeo and Loom are read as the video", () => {
  const cases: [string, unknown][] = [
    [`https://www.youtube.com/watch?v=${yt}`, { provider: "youtube", id: yt }],
    [
      `https://youtube.com/watch?v=${yt}&t=1m30s`,
      { provider: "youtube", id: yt, start: 90 },
    ],
    [`https://m.youtube.com/watch?v=${yt}`, { provider: "youtube", id: yt }],
    [`https://youtu.be/${yt}?t=42`, { provider: "youtube", id: yt, start: 42 }],
    [`https://www.youtube.com/shorts/${yt}`, { provider: "youtube", id: yt }],
    [`https://www.youtube.com/embed/${yt}`, { provider: "youtube", id: yt }],
    [
      `https://www.youtube-nocookie.com/embed/${yt}?start=5`,
      { provider: "youtube", id: yt, start: 5 },
    ],
    ["https://vimeo.com/76979871", { provider: "vimeo", id: "76979871" }],
    [
      "https://vimeo.com/76979871/8272103f6e",
      { provider: "vimeo", id: "76979871", hash: "8272103f6e" },
    ],
    [
      "https://player.vimeo.com/video/76979871?h=8272103f6e",
      { provider: "vimeo", id: "76979871", hash: "8272103f6e" },
    ],
    [
      "https://vimeo.com/channels/staffpicks/76979871",
      { provider: "vimeo", id: "76979871" },
    ],
    [`https://www.loom.com/share/${loom}`, { provider: "loom", id: loom }],
    [`https://loom.com/embed/${loom}?sid=x`, { provider: "loom", id: loom }],
  ];
  for (const [url, expected] of cases)
    assert.deepEqual(parseVideoUrl(url), expected, url);
});

test("anything else is refused, however close it looks", () => {
  for (const url of [
    "",
    `http://www.youtube.com/watch?v=${yt}`,
    `//www.youtube.com/watch?v=${yt}`,
    `www.youtube.com/watch?v=${yt}`,
    `https://www.youtube.com.evil.com/watch?v=${yt}`,
    `https://evil.com/www.youtube.com/watch?v=${yt}`,
    `https://youtube.com@evil.com/watch?v=${yt}`,
    `https://user:pass@www.youtube.com/watch?v=${yt}`,
    `https://www.youtube.com:8443/watch?v=${yt}`,
    `https://www.youtube.com/watch?v=${yt}"onload="x`,
    `https://www.youtube.com/watch?v=${yt.slice(0, 10)}`,
    `https://www.youtube.com/watch/extra?v=${yt}`,
    `https://youtu.be/${yt}/more`,
    `https://www.youtube.com/watch?v=${yt} `.repeat(2),
    "https://vimeo.com/abc",
    "https://vimeo.com/76979871/not-a-hash",
    "https://player.vimeo.com/video/76979871?h=<script>",
    "https://loom.com/share/not-an-id",
    `https://www.loom.com/share/${loom}/x`,
    `javascript:alert(1)//https://youtu.be/${yt}`,
    "data:text/html,<script>alert(1)</script>",
    `https://www.youtube.com\\@evil.com/watch?v=${yt}`,
  ])
    assert.equal(parseVideoUrl(url), null, url);
});

test("players load from the privacy hosts, built from the parsed video", () => {
  assert.equal(
    videoEmbedSrc({ provider: "youtube", id: yt, start: 90 }),
    `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0&playsinline=1&start=90`,
  );
  assert.equal(
    videoEmbedSrc({ provider: "vimeo", id: "76979871", hash: "8272103f6e" }),
    "https://player.vimeo.com/video/76979871?dnt=1&autoplay=1&h=8272103f6e",
  );
  assert.equal(
    videoEmbedSrc({ provider: "loom", id: loom }),
    `https://www.loom.com/embed/${loom}?autoplay=1`,
  );
  assert.equal(
    videoPoster({ provider: "youtube", id: yt })?.src,
    `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`,
  );
  assert.equal(videoPoster({ provider: "vimeo", id: "1" }), null);
});

test("the editor's video field adds https and explains a refusal", () => {
  assert.deepEqual(videoInput(""), { value: "" });
  assert.deepEqual(videoInput(` youtu.be/${yt} `), {
    value: `https://youtu.be/${yt}`,
  });
  assert.deepEqual(videoInput(`http://vimeo.com/76979871`), {
    value: "https://vimeo.com/76979871",
  });
  assert.deepEqual(videoInput("https://example.com/video.mp4"), {
    error: embedErrors.video,
  });
  assert.deepEqual(videoInput("javascript:alert(1)"), {
    error: embedErrors.video,
  });
});

test("maps take a place, a Google Maps embed link or its snippet", () => {
  assert.deepEqual(parseMapPlace("10 Downing Street, London"), {
    kind: "place",
    query: "10 Downing Street, London",
  });
  const embed = "https://www.google.com/maps/embed?pb=!1m18!1m12";
  assert.deepEqual(parseMapPlace(embed), { kind: "embed", pb: "!1m18!1m12" });
  assert.equal(
    mapEmbedSrc({ kind: "place", query: "Café & Bar" }, 99),
    "https://www.google.com/maps?q=Caf%C3%A9%20%26%20Bar&z=21&output=embed",
  );
  // The field keeps Google's own embed address, without anything added.
  assert.deepEqual(
    mapInput(`<iframe src="${embed}&amp;x=1" width="600"></iframe>`),
    { value: embed },
  );
  assert.deepEqual(
    mapInput("https://www.google.com/maps/place/Big+Ben/@51.5,-0.12,17z"),
    { value: "Big Ben" },
  );
  assert.deepEqual(mapInput("https://maps.app.goo.gl/abc123"), {
    error: embedErrors.mapShortLink,
  });
  // The field upgrades http to https; a saved place never takes http.
  assert.deepEqual(mapInput("http://www.google.com/maps/embed?pb=1"), {
    value: "https://www.google.com/maps/embed?pb=1",
  });
  assert.equal(parseMapPlace("http://www.google.com/maps/embed?pb=1"), null);
  assert.deepEqual(mapInput("https://www.google.com/maps?q=Big+Ben"), {
    value: "Big Ben",
  });
  for (const text of [
    "https://evil.com/maps/embed?pb=1",
    "https://www.google.com/search?q=x",
    "https://www.google.com/maps/@51.5,-0.12,17z",
    "https://www.google.com.evil.com/maps/embed?pb=1",
    "javascript:alert(1)",
    "<script>alert(1)</script>",
    "x".repeat(embedLimits.place + 1),
  ])
    assert.ok("error" in mapInput(text), text);
});

test("a map's iframe address is rebuilt from what was parsed, never passed through", () => {
  // Google's own escapes stay as they are; anything added is dropped.
  const pb =
    "!1m18!1m12!1m3!1d2483.5!2d-0.12!3d51.5!3m3!1m2!1s0x4876%3A0x42!2sBig%20Ben!5e0";
  const source = parseMapPlace(
    `https://www.google.com/maps/embed?pb=${pb}&evil=1#x`,
  );
  assert.deepEqual(source, { kind: "embed", pb });
  assert.equal(
    source && mapEmbedSrc(source),
    `https://www.google.com/maps/embed?pb=${pb}`,
  );
  for (const link of [
    "https://www.google.com/maps/embed",
    "https://www.google.com/maps/embed?pb=",
    "https://www.google.com/maps/embed?x=1",
    'https://www.google.com/maps/embed?pb=!1m2"onload=alert(1)',
    "https://www.google.com/maps/embed?pb=!1m2;x=(1)",
    "https://www.google.com/maps/embed?pb=!1m2+1",
    "https://www.google.com/maps/embed/v1/place?key=k&q=Paris",
    "https://www.google.com/maps/embed/../../evil?pb=1",
  ])
    assert.equal(parseMapPlace(link), null, link);

  // An older output=embed link is the place it searched for.
  const old = "https://maps.google.com/maps?q=Big+Ben&z=15&output=embed";
  assert.deepEqual(parseMapPlace(old), { kind: "place", query: "Big Ben" });
  assert.deepEqual(mapInput(old), { value: "Big Ben" });
  assert.equal(
    mapEmbedSrc({ kind: "place", query: "Big Ben" }),
    "https://www.google.com/maps?q=Big%20Ben&z=14&output=embed",
  );
  for (const link of [
    "https://www.google.com/maps/url?q=https://evil.example&output=embed",
    "https://www.google.com/maps?q=javascript:alert(1)&output=embed",
    "https://www.google.com/maps?q=%3Cscript%3E&output=embed",
    "https://www.google.com/maps?output=embed",
    "https://www.google.com/search?q=Paris&output=embed",
  ]) {
    assert.equal(parseMapPlace(link), null, link);
    assert.ok("error" in mapInput(link), link);
  }

  assert.equal(
    mapOpenHref({ kind: "place", query: "Café & Bar" }),
    "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20%26%20Bar",
  );
  assert.equal(mapOpenHref({ kind: "embed", pb }), null);
});

test("HTML embeds run in a sandbox without the page's origin", () => {
  assert.equal(htmlEmbedSandbox, "allow-scripts allow-popups");
  assert.ok(!htmlEmbedSandbox.includes("allow-same-origin"));
});

function pageWith(
  name: PageComponentName,
  props: Record<string, unknown>,
): PageContent {
  const page = starterPageContent("Embeds");
  page.embed = {
    type: { resolvedName: name },
    isCanvas: false,
    props,
    displayName: name,
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "hero",
  };
  page.hero?.nodes.push("embed");
  return page;
}

const refusal = (content: PageContent) => {
  const result = pageContentSchema.safeParse(content);
  return result.success ? null : result.error.issues.map((i) => i.message);
};

test("saving refuses embeds the allowlist and limits don't take", () => {
  assert.equal(
    refusal(pageWith("VideoEmbed", { url: `https://youtu.be/${yt}` })),
    null,
  );
  assert.equal(refusal(pageWith("VideoEmbed", { url: "" })), null);
  assert.ok(
    refusal(
      pageWith("VideoEmbed", { url: "https://evil.com/watch?v=x" }),
    )?.includes(embedErrors.video),
  );
  assert.ok(
    refusal(
      pageWith("VideoEmbed", { url: `https://youtu.be/${yt}`, ratio: "2 / 1" }),
    ),
  );
  // The video's own poster is an image like any other: its src is checked
  // where it sits, inside the poster.
  assert.equal(
    refusal(
      pageWith("VideoEmbed", {
        poster: { src: "/site/desk.webp", alt: "A desk" },
      }),
    ),
    null,
  );
  assert.ok(
    refusal(pageWith("VideoEmbed", { poster: { src: "javascript:alert(1)" } })),
  );
  assert.equal(
    refusal(pageWith("MapEmbed", { place: "Paris", zoom: 12 })),
    null,
  );
  assert.ok(
    refusal(
      pageWith("MapEmbed", { place: "https://evil.com/maps/embed?pb=1" }),
    )?.includes(embedErrors.map),
  );
  assert.ok(refusal(pageWith("MapEmbed", { place: "Paris", zoom: 40 })));
});

test("HTML embed code is kept up to 20,000 characters", () => {
  assert.equal(
    refusal(pageWith("HtmlEmbed", { html: "<p>x</p>".repeat(1875) })),
    null,
  );
  assert.ok(
    refusal(
      pageWith("HtmlEmbed", { html: "x".repeat(embedLimits.html + 1) }),
    )?.includes(embedErrors.html),
  );
  assert.ok(refusal(pageWith("HtmlEmbed", { html: "", height: 99_999 })));
  assert.ok(refusal(pageWith("HtmlEmbed", { html: "", fit: "yes" })));
});

test("slideshow, accordion and image switches must be what they say", () => {
  assert.equal(
    refusal(pageWith("Slideshow", { perView: 3, interval: 6, autoplay: true })),
    null,
  );
  assert.ok(refusal(pageWith("Slideshow", { perView: 9 })));
  assert.ok(refusal(pageWith("Slideshow", { interval: 1 })));
  assert.ok(refusal(pageWith("Slideshow", { loop: "yes" })));
  assert.ok(refusal(pageWith("Accordion", { multiple: 1 })));
  assert.ok(refusal(pageWith("Tabs", { look: "neon" })));
  assert.ok(refusal(pageWith("Image", { src: "", lightbox: "on" })));
  assert.equal(refusal(pageWith("Image", { src: "", lightbox: true })), null);
});

test("titles and labels must be text, which the page reads as words", () => {
  for (const name of ["VideoEmbed", "MapEmbed", "HtmlEmbed"] as const) {
    assert.equal(refusal(pageWith(name, { title: "Our office" })), null, name);
    for (const title of [42, { a: 1 }, ["x"], true, null])
      assert.ok(refusal(pageWith(name, { title })), `${name} ${title}`);
  }
  for (const name of ["Tabs", "Slideshow", "Item"] as const) {
    assert.equal(refusal(pageWith(name, { label: "Work" })), null, name);
    for (const label of [42, { a: 1 }, ["x"], false, null])
      assert.ok(refusal(pageWith(name, { label })), `${name} ${label}`);
  }
});

test("site search and llms-full.txt read an embed's words, never its code", () => {
  const page = pageWith("HtmlEmbed", {
    html: '<script src="https://widgets.example/book.js"></script><p>Pick a time</p>',
    title: "Booking widget",
    height: 360,
  });
  const map = pageWith("MapEmbed", {
    place: "10 Downing Street, London",
    title: "Our office",
    ratio: "4 / 3",
  }).embed;
  const video = pageWith("VideoEmbed", {
    url: `https://www.youtube.com/watch?v=${yt}`,
    title: "Product tour",
    ratio: "16 / 9",
    poster: { src: "/site/tour.webp", alt: "The dashboard" },
  }).embed;
  if (!map || !video) throw new Error("no embed node");
  page.map = map;
  page.video = video;
  page.hero?.nodes.push("map", "video");
  const text = pageText(page);
  for (const words of [
    "Booking widget",
    "10 Downing Street, London",
    "Our office",
    "Product tour",
    "The dashboard",
  ])
    assert.ok(text.includes(words), words);
  for (const code of ["<script", "Pick a time", "16 / 9", "4 / 3", "youtube"])
    assert.ok(!text.includes(code), code);
});
