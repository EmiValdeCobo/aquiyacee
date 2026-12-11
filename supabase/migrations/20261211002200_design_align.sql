-- Align new tombstones with DESIGN.md while retaining classic and pixel values
-- so existing graves remain readable.
alter type public.tomb_design add value if not exists 'arch';
alter type public.tomb_design add value if not exists 'cross';
alter type public.tomb_design add value if not exists 'celtic';
alter type public.tomb_design add value if not exists 'old';
alter type public.tomb_design add value if not exists 'gothic';
