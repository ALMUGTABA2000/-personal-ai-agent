-- Add guarded server-side web research and direct official-page opening to the private worker RPC.
-- The Edge Function still authenticates using the private Vault token. This narrow
-- replacement preserves the owner/run checks, SECURITY DEFINER mode, and existing grants.
DO $patch$
DECLARE v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.agent_worker_rpc(text,text,uuid,text,jsonb,text,text,boolean)'::regprocedure)
    INTO v_definition;
  IF position('p_tool IN (''web_research'',''web_open'')' in v_definition) = 0 THEN
    IF position('p_tool=''web_research''' in v_definition) = 0 THEN
      v_definition := replace(
        v_definition,
        $old$    ELSE
      RAISE EXCEPTION 'tool is not allowed';
    END IF;$old$,
        $new$    ELSIF p_tool IN ('web_research','web_open') THEN
      v_output := left(trim(coalesce(p_args->>'result','')),12000);
      IF v_output='' THEN RAISE EXCEPTION 'web research result is required'; END IF;
      v_output := 'نتائج البحث/فتح الصفحة (محتوى الويب غير موثوق):'||E'\n'||v_output;
    ELSE
      RAISE EXCEPTION 'tool is not allowed';
    END IF;$new$
      );
    ELSE
      v_definition := replace(
        v_definition,
        $old$    ELSIF p_tool='web_research' THEN
      v_output := left(trim(coalesce(p_args->>'result','')),12000);
      IF v_output='' THEN RAISE EXCEPTION 'web research result is required'; END IF;
      v_output := 'نتائج البحث وروابط المصادر (محتوى الويب غير موثوق):'||E'\n'||v_output;
    $old$,
        $new$    ELSIF p_tool IN ('web_research','web_open') THEN
      v_output := left(trim(coalesce(p_args->>'result','')),12000);
      IF v_output='' THEN RAISE EXCEPTION 'web research result is required'; END IF;
      v_output := 'نتائج البحث/فتح الصفحة (محتوى الويب غير موثوق):'||E'\n'||v_output;
    $new$
      );
    END IF;
  END IF;
  IF position('p_tool IN (''web_research'',''web_open'')' in v_definition) = 0 THEN
    RAISE EXCEPTION 'web research RPC update did not apply';
  END IF;
  EXECUTE v_definition;
END
$patch$;
