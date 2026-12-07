-- Align the original seeded gallery copy with the venue's updated description.
-- Only replace exact seed values: any text edited by the owners is left alone.
-- Safe to run more than once. Existing images, links and menu prices are untouched.

update public.gallery_photos
set tag = 'The room'
where image_url = '/img/room.jpg'
  and tag = 'Candlelight';

update public.gallery_photos
set alt = 'A table with a fringed lamp, red rose and velvet chairs at Black Rose Lounge'
where image_url = '/img/room.jpg'
  and alt = 'Candlelit table with fringed mosaic lamp, fresh red rose, and velvet chairs at Black Rose Lounge';

update public.gallery_photos
set alt = 'Terracotta corner banquette with a gilded mirror, woven tapestry, mosaic sconces, embroidered cushions and a red rose'
where image_url = '/img/gallery/banquette-corner.jpg'
  and alt = 'Terracotta corner banquette with ornate gilded round mirror, woven tapestry, lit Turkish mosaic sconces, embroidered cushions, candle, and red rose';

update public.gallery_photos
set alt = 'Crimson and plum velvet chairs around tiled tables with red roses and the Black Rose menu'
where image_url = '/img/gallery/velvet-tables.jpg'
  and alt = 'Deep crimson and plum velvet chairs around tiled tables with candles, red roses, and the Black Rose menu';

update public.gallery_photos
set alt = 'Table set with a red rose and the Black Rose menu, looking toward mosaic lamps and a terracotta wall'
where image_url = '/img/gallery/table-for-two.jpg'
  and alt = 'Intimate table set with candle, red rose, and printed Black Rose menu looking toward stained-glass mosaic lamps and terracotta wall';

update public.social_posts
set caption = 'Mosaic lamps, velvet seating and the corner banquette at Black Rose Lounge in Suite 201.'
where image_url = '/img/gallery/banquette-corner.jpg'
  and caption = 'Candles lit, mosaic lamps warm, and the corner banquette set for the evening in Suite 201 on Djibouti Street.';

update public.social_posts
set caption = 'A glimpse of Black Rose Lounge, where friends old and new come together.'
where image_url = '/img/room.jpg'
  and caption = '“An oasis in hectic Addis Ababa.” Candlelight, a properly made cocktail, and a conversation you can actually hear — since 2003.';

update public.menu_items
set description = 'Dark, floral, dry.'
where name = 'Black Rose'
  and description = 'Ordered by name since 2003 — dark, floral, dry.';
