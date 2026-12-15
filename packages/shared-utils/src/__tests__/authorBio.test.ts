import { describe, it, expect } from "vitest";
import { sanitizeAuthorBioHtml, stripHtmlTags } from "../string";

describe("sanitizeAuthorBioHtml", () => {
  it("extracts body content and preserves safe hyperlinks from a full HTML document", () => {
    const raw = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Vishwas Mokashi Author Bio</title>
</head>
<body style="font-family: Arial, sans-serif; color: #222222;">
<h2>About the Author</h2>
<p><strong>Vishwas Mokashi</strong> has been riding motorcycles for 39 years.</p>
<p>His <a href="https://www.xbhp.com/talkies/tourer/9534-my-first-ride-ever-khardung-la-18380-ft-riding-to-the-world-s-highest-motorabl" style="color: #0000ff;">travelogue of the ride to Khardung La</a> has drawn around 1.5 lakh views.</p>
<p>The other was a <a href="https://www.youtube.com/watch?v=c_b3A4kWGDM" style="color: #0000ff;">ride across the country (watch the video)</a>.</p>
</body>
</html>`;

    const result = sanitizeAuthorBioHtml(raw);
    expect(result).not.toContain("<!DOCTYPE");
    expect(result).not.toContain("<head>");
    expect(result).not.toContain("<body");
    expect(result).toContain("<h2>About the Author</h2>");
    expect(result).toContain("<strong>Vishwas Mokashi</strong>");
    expect(result).toContain(
      '<a href="https://www.xbhp.com/talkies/tourer/9534-my-first-ride-ever-khardung-la-18380-ft-riding-to-the-world-s-highest-motorabl" target="_blank" rel="noopener noreferrer">travelogue of the ride to Khardung La</a>'
    );
    expect(result).toContain(
      '<a href="https://www.youtube.com/watch?v=c_b3A4kWGDM" target="_blank" rel="noopener noreferrer">ride across the country (watch the video)</a>'
    );
  });

  it("strips dangerous scripts, event handlers, and javascript: links", () => {
    const dirty = `<p onclick="alert(1)">Hello</p><script>alert('xss')</script><a href="javascript:alert(2)">Bad Link</a><a href="/guides">Good Internal</a>`;
    const result = sanitizeAuthorBioHtml(dirty);
    expect(result).toBe('<p>Hello</p>Bad Link<a href="/guides">Good Internal</a>');
  });

  it("passes plain text through unchanged", () => {
    const plain = "15+ years riding experience across the Himalayas.";
    expect(sanitizeAuthorBioHtml(plain)).toBe(plain);
  });
});

describe("stripHtmlTags", () => {
  it("extracts clean plain text from HTML bio", () => {
    const html = `<h2>About the Author</h2><p><strong>Vishwas</strong> wrote <a href="https://example.com">this guide</a>.</p>`;
    expect(stripHtmlTags(html)).toBe("About the Author Vishwas wrote this guide .");
  });
});
