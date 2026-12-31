import assert from "node:assert/strict";
import { gallery, homeStory, venue } from "../content/site";
import gallerySeed from "../content/gallery-seed.json";

const welcome = "Black Rose is a welcoming space where old connections are rekindled and new memories made.";
assert.equal(homeStory.welcome, welcome);
assert.equal(`${homeStory.welcomeLead} ${homeStory.welcomeHighlight}`, welcome);
assert.equal(venue.tagline, welcome);
assert.equal(venue.address.line2, "Near Saro Maria Hotel");
assert.match(venue.address.full, /near Saro Maria Hotel/i);
assert.doesNotMatch(JSON.stringify(venue), /Djibouti/i);
for (const [url, parameter] of [[venue.mapUrl, "query"], [venue.directionsUrl, "destination"]]) {
  const map = new URL(url);
  assert.equal(map.hostname, "www.google.com");
  assert.equal(map.searchParams.get("api"), "1");
  const destination = map.searchParams.get(parameter) ?? "";
  assert.match(destination, /Black Rose Lounge/);
  assert.match(destination, /Yegemiya Plaza/);
  assert.match(destination, /Saro Maria Hotel/);
  assert.match(destination, /Addis Ababa/);
  assert.doesNotMatch(destination, /Djibouti/i);
}
assert.equal(gallery.find((photo) => photo.src === "/img/gallery/banquette-corner.jpg")?.cap, "VIP");
assert.equal(gallerySeed.photos.find((photo) => photo.image_url === "/img/gallery/banquette-corner.jpg")?.title, "VIP");
console.log("Home welcome, location, map links, and VIP gallery seed: OK");
