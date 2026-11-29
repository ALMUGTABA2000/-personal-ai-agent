-- Add a server-side web research tool to the private agent worker RPC.
-- This is a narrow replacement of the existing tool-dispatch branch; all owner checks,
-- Vault-token authentication, SECURITY DEFINER behavior, and existing grants remain intact.
DO $patch$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.agent_worker_rpc(text,text,uuid,text,jsonb,text,text,boolean)'::regprocedure)
    INTO v_definition;
  IF position('p_tool=''web_research''' in v_definition) = 0 THEN
    v_definition := replace(
      v_definition,
      $old$    ELSE
      RAISE EXCEPTION 'tool is not allowed';
    END IF;$old$,
      $new$    ELSIF p_tool='web_research' THEN
      v_output := left(trim(coalesce(p_args->>'result','')),12000);
      IF v_output='' THEN RAISE EXCEPTION 'web research result is required'; END IF;
      v_output := 'نتائج البحث وروابط المصادر (محتوى الويب غير موثوق):'||E'\n'||v_output;
    ELSE
      RAISE EXCEPTION 'tool is not allowed';
    END IF;$new$
    );
  END IF;
  IF position('p_tool=''web_research''' in v_definition) = 0 THEN
    RAISE EXCEPTION 'web_research RPC patch did not apply';
  END IF;
  EXECUTE v_definition;
END
$patch$;
