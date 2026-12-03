-- Read-only hosted definition captured 2026-12-04; synthetic replay, no credentials.
CREATE OR REPLACE FUNCTION public.get_lab_dip_report()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
    SELECT COALESCE(
        jsonb_agg(
            to_jsonb(r)
            ORDER BY r.colour, r.brand, r.edition, r.version
        ),
        '[]'::jsonb
    )
    FROM (
        SELECT
            c.name AS colour,
            c.pantone_code,
            b.brand,
            l.edition,
            v.version,
            s.status AS current_status
        FROM garments_erp.color_map c
        LEFT JOIN garments_erp.color_map_by_brand cb
            ON cb.color_map_id = c.id
        LEFT JOIN garments_erp.brand_list b
            ON b.id = cb.brand_list_id
        LEFT JOIN garments_erp.lab_dip l
            ON l.color_map_by_brand_id = cb.id
        LEFT JOIN garments_erp.view_lab_dip_version_current v
            ON v.lab_dip_id = l.id
        LEFT JOIN garments_erp.lab_dip_version_status s
            ON s.id = v.lab_dip_status_id
    ) r;
$function$;

revoke all on function public.get_lab_dip_report() from public, anon, authenticated;
grant execute on function public.get_lab_dip_report() to service_role;

