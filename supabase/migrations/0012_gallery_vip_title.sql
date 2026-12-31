-- Rename the original gallery photo without overwriting any staff-customized title.
-- This does not change the photo, its visibility, social posts, or guest records.
do $$
declare
  changed integer;
begin
  update public.gallery_photos
     set title = 'VIP'
   where image_url = '/img/gallery/banquette-corner.jpg'
     and title = 'The corner banquette';
  get diagnostics changed = row_count;
  if changed > 1 then
    raise exception 'More than one default VIP photo matched; inspect before updating';
  end if;
end;
$$;
