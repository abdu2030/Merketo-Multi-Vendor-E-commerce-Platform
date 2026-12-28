import { isRobot, toSource } from "./visit-source";

describe("Where a visit came from", () => {
  it("is the site with the link, however it writes its own name", () => {
    expect(["www.google.com", "google.com.et", "com.google.android.googlequicksearchbox"].map(toSource)).toEqual(["google.com", "google.com", "google.com"]);
    expect(["l.facebook.com", "m.facebook.com", "l.instagram.com", "t.me", "web.telegram.org", "t.co"].map(toSource)).toEqual([
      "facebook.com", "facebook.com", "instagram.com", "telegram.org", "telegram.org", "x.com"
    ]);
    expect(["Blog.Example.org", "google.example.org", "notfacebook.com"].map(toSource)).toEqual(["blog.example.org", "google.example.org", "notfacebook.com"]);
  });

  it("is left out when it isn't a site", () => {
    expect([undefined, "", "localhost", "192.168.1.4", "a b.com", "<b>.com", `${"a".repeat(90)}.com`].map(toSource)).toEqual(["", "", "", "", "", "", ""]);
  });

  it("doesn't count programs", () => {
    expect([undefined, "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "curl/8.4", "Mozilla/5.0 HeadlessChrome/131"].map(isRobot)).toEqual([true, true, true, true]);
    expect(isRobot("Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")).toBe(false);
  });
});
