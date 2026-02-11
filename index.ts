import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

serve(async (req) => {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  try {
    // 1. استلام البيانات من الـ Webhook (عند حدوث Insert في الجدول الوسيط)
    const { record } = await req.json()
    const { order_id, merchant_id, provider_id, payload } = record

    // 2. جلب "خريطة الطريق" للشركة (الرابط، الإندبوينت، نوع التوثيق)
    const { data: apiInfo } = await supabase
      .from('shipping_providers_api_data')
      .select('*').eq('provider_id', provider_id).single()

    // 3. جلب "مفاتيح التاجر" (التوكن الخاص به لهذه الشركة)
    const { data: merchantConfig } = await supabase
      .from('shipping_configurations')
      .select('*').eq('merchant_id', merchant_id).eq('provider_name', provider_id).single()

    if (!apiInfo || !merchantConfig) throw new Error("بيانات الربط مفقودة")

    // 4. بناء الرابط النهائي
    const fullUrl = (apiInfo.base_url + apiInfo.create_endpoint).replace(/([^:]\/)\/+/g, "$1")

    // 5. الإرسال الفعلي لشركة الشحن (سيرفر إلى سيرفر - أمان مطلق)
    const response = await fetch(fullUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `${apiInfo.auth_prefix} ${merchantConfig.api_token}`,
        'X-API-Key': merchantConfig.api_key || ''
      },
      body: JSON.stringify(payload) // نرسل البيانات كما هي
    })

    const result = await response.json()

    // 6. تحديث الجدول الوسيط بالنتيجة (لتعرف النافذة أن الشحن تم)
    await supabase.from('shipping_queue').update({ 
      status: response.ok ? 'success' : 'failed',
      response_log: JSON.stringify(result)
    }).eq('id', record.id)

    return new Response(JSON.stringify({ status: 'done' }), { status: 200 })

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 400 })
  }
})
