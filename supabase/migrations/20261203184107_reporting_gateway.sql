begin;
set local lock_timeout = '10s';
-- Reconcile the manually created RPC without dropping dependants or changing its contract.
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
-- Hosted service_role already has these reads. New views/tables added after the
-- schema baseline do not inherit them on fresh replay; preserve SECURITY INVOKER.
grant select on garments_erp.color_map, garments_erp.color_map_by_brand,
 garments_erp.brand_list, garments_erp.lab_dip, garments_erp.lab_dip_version,
 garments_erp.lab_dip_version_item, garments_erp.view_lab_dip_version_current,
 garments_erp.lab_dip_version_status to service_role;
commit;

