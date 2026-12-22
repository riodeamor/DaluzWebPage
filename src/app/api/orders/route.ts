import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { readMissionPoints } from '@/lib/commerce/mission-points.server';
import { cookies } from 'next/headers';

// Force dynamic rendering for this route
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const cookieStore = cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value;
          },
          set(name: string, value: string, options: any) {
            // For API routes, we don't set cookies
          },
          remove(name: string, options: any) {
            // For API routes, we don't remove cookies
          },
        },
      }
    );

    // Get authenticated user
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    
    if (authError || !user) {
      return NextResponse.json({ 
        error: 'Authentication required' 
      }, { status: 401 });
    }

    // Fetch user's orders with order items
    const { data: orders, error: ordersError } = await supabase
      .from('orders')
      .select(`
        *,
        order_items (
          *,
          product_name,
          variant_title
        )
      `)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (ordersError) {
      console.error('Error fetching orders:', ordersError);
      return NextResponse.json({ 
        error: 'Failed to fetch orders' 
      }, { status: 500 });
    }

    const points = await readMissionPoints().catch(() => null);
    const reviewPhotoPoints = points?.review_photo ?? 0;
    const storyPoints = points?.product_story ?? 0;
    const { data: media } = reviewPhotoPoints || storyPoints
      ? await supabase.from("loyalty_media_submissions").select("product_id,mission,status")
      : { data: [] };
    return NextResponse.json({
      success: true,
      mediaMissions: { reviewPhotoPoints, storyPoints, submissions: media ?? [], settingsUnavailable: !points },
      orders: orders || []
    });

  } catch (error) {
    console.error('Orders API error:', error);
    return NextResponse.json({ 
      error: 'Internal server error' 
    }, { status: 500 });
  }
}
