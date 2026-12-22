"use client";

import MediaMission from "./MediaMission";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthContext } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { 
  Package, 
  Truck, 
  CheckCircle, 
  Clock, 
  MapPin,
  Eye,
  Download,
  ArrowRight,
  Calendar,
  CreditCard,
  X,
  XCircle
} from "lucide-react";

interface Order {
  payment_status: string;
  id: string;
  order_number: string;
  created_at: string;
  status: string;
  total_amount: number;
  subtotal?: number | null;
  shipping_amount?: number | null;
  discount_amount?: number | null;
  shipping_carrier_name?: string | null;
  order_gift?: { product: string; variety: string | null } | null;
  point_reward?: { product: string; variety: string | null; points: number } | null;
  currency: string;
  mercadopago_payment_id?: string;
  payment_method?: string;
  standalone_point_rewards?: { product: string; variety: string | null; points: number }[];
  order_items: Array<{
    product_id?: string;
    product_name: string;
    quantity: number;
    unit_price: number;
    variant_title?: string;
  }>;
}

function paymentLabel(order: Order) {
  if (order.payment_method === "bank_transfer") return "Transferencia bancaria";
  if (order.payment_method === "mercadopago" || order.mercadopago_payment_id) return "Mercado Pago";
  return order.payment_method || "Sin especificar";
}

export default function OrdersPage() {
  const { user } = useAuthContext();
  const router = useRouter();
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [media, setMedia] = useState<{
    reviewPhotoPoints: number; storyPoints: number; settingsUnavailable?: boolean;
    submissions: { product_id: string; mission: string; status: "pending" | "approved" | "rejected" }[];
  } | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      fetchOrders();
    }
  }, [user]);

  const fetchOrders = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/orders');
      
      if (!response.ok) {
        throw new Error('Failed to fetch orders');
      }
      
      const data = await response.json();
      setOrders(data.orders || []);
      setMedia(data.mediaMissions ?? null);
    } catch (err) {
      console.error('Error fetching orders:', err);
      setError('No se pudieron cargar tus pedidos');
    } finally {
      setLoading(false);
    }
  };

  const formatPrice = (amount: number) => {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
    }).format(amount);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('es-AR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return (
          <Badge className="bg-[#005080] text-white">
            <CheckCircle className="h-3 w-3 mr-1" />
            Completado
          </Badge>
        );
      case 'pending':
        return (
          <Badge className="bg-[#16345F] text-[#FFF2E9]">
            <Clock className="h-3 w-3 mr-1" />
            Pendiente
          </Badge>
        );
      case 'processing':
        return (
          <Badge className="bg-azul-profundo text-white">
            <Clock className="h-3 w-3 mr-1" />
            Procesando
          </Badge>
        );
      case 'failed':
        return (
          <Badge className="bg-red-500 text-white">
            <XCircle className="h-3 w-3 mr-1" />
            Fallido
          </Badge>
        );
      case 'cancelled':
        return (
          <Badge variant="secondary">
            <X className="h-3 w-3 mr-1" />
            Cancelado
          </Badge>
        );
      default:
        return (
          <Badge variant="secondary">
            {status}
          </Badge>
        );
    }
  };

  const getStatusDescription = (status: string) => {
    switch (status) {
      case 'completed':
        return 'Tu pedido ha sido completado exitosamente';
      case 'pending':
        return 'Tu pago está siendo procesado';
      case 'processing':
        return 'Estamos preparando tu pedido';
      case 'failed':
        return 'Hubo un problema con el pago';
      case 'cancelled':
        return 'El pedido fue cancelado';
      default:
        return `Estado: ${status}`;
    }
  };

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <p className="text-[#16345F]">Debes iniciar sesión para ver tus pedidos</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#005080] mx-auto"></div>
          <p className="mt-2 text-[#16345F]">Cargando tus pedidos...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-azul-profundo">Mis Pedidos</h1>
        {media?.settingsUnavailable && <p role="status">No pudimos consultar las misiones. Intentá nuevamente.</p>}
        <p className="text-[#16345F]">
          Revisa el estado y detalles de todos tus pedidos
        </p>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-4 text-center">
            <p className="text-red-600">{error}</p>
            <Button 
              onClick={fetchOrders} 
              variant="outline" 
              className="account-secondary mt-2"
            >
              Reintentar
            </Button>
          </CardContent>
        </Card>
      )}

      {orders.length === 0 ? (
        /* Empty State */
        <Card 
          className="text-center py-12 shadow-alkimya border-0 overflow-hidden" 
          style={{ 
            borderRadius: '0px 15px',
            backgroundColor: '#FFFFFF'
          }}
        >
          <CardContent>
            <Package className="h-16 w-16 text-[#16345F] mx-auto mb-4" />
            <h3 className="text-xl font-semibold text-azul-profundo mb-2">
              Aún no tienes pedidos
            </h3>
            <p className="text-[#16345F] mb-6">
              Cuando realices tu primera compra, aparecerá aquí
            </p>
            <Button
              className="account-primary"
              onClick={() => router.push('/productos')}
            >
              Explorar Productos
            </Button>
          </CardContent>
        </Card>
      ) : (
        /* Orders List */
        <div className="space-y-4">
          {orders.map((order) => (
            <Card 
              key={order.id} 
              className="transition-all duration-200 hover:shadow-md shadow-alkimya border-0 overflow-hidden"
              style={{ 
                borderRadius: '0px 15px',
                backgroundColor: '#FFFFFF'
              }}
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-lg text-azul-profundo">
                      Pedido #{order.order_number}
                    </CardTitle>
                    <div className="flex items-center gap-4 text-sm text-[#16345F] mt-1">
                      <div className="flex items-center gap-1">
                        <Calendar className="h-4 w-4" />
                        {formatDate(order.created_at)}
                      </div>
                      <div className="flex items-center gap-1">
                        <CreditCard className="h-4 w-4" />
                        {formatPrice(order.total_amount)}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    {getStatusBadge(order.status)}
                    <p className="text-xs text-[#16345F] mt-1">
                      {getStatusDescription(order.status)}
                    </p>
                  </div>
                </div>
              </CardHeader>
              
              <CardContent className="space-y-4">
                {/* Order Items */}
                <div className="space-y-2">
                  <h4 className="font-semibold text-azul-profundo">Productos:</h4>
                  {order.standalone_point_rewards?.length ? <ul className="rounded-lg border p-3">
                    {order.standalone_point_rewards.map((reward, index) => <li key={index}>
                      {reward.product}{reward.variety ? ` · ${reward.variety}` : ""} · {reward.points.toLocaleString("es-AR")} puntos
                    </li>)}
                    <li>Preparación · 200 puntos</li>
                  </ul> : null}
                  {order.order_items.map((item, index) => (
                    <div 
                      key={index} 
                      className="flex justify-between items-center bg-[#F5F8FA] p-3 rounded-lg"
                      style={{
                        backgroundColor: '#F5F8FA',
                        borderWidth: '1px',
                        borderColor: 'rgba(22, 52, 95, 0.1)'
                      }}
                    >
                      <div>
                        <p className="font-medium text-azul-profundo">{item.product_name}</p>
                        {item.variant_title && (
                          <p className="text-xs text-[#16345F]">Variante: {item.variant_title}</p>
                        )}
                        <p className="text-sm text-[#16345F]">Cantidad: {item.quantity}</p>
                        {media && order.status === "delivered" && order.payment_status === "paid" && item.product_id && (
                          <div className="mt-2 space-y-1 text-sm">
                            {media.reviewPhotoPoints > 0 && <MediaMission orderId={order.id} productId={item.product_id}
                              mission="review_photo" points={media.reviewPhotoPoints}
                              status={media.submissions.find(entry => entry.product_id === item.product_id && entry.mission === "review_photo")?.status} />}
                            {media.storyPoints > 0 && <MediaMission orderId={order.id} productId={item.product_id}
                              mission="product_story" points={media.storyPoints}
                              status={media.submissions.find(entry => entry.product_id === item.product_id && entry.mission === "product_story")?.status} />}
                          </div>
                        )}
                      </div>
                      <p className="font-semibold text-azul-profundo">
                        {formatPrice(item.unit_price)}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Payment Info */}
                <div className="space-y-2">
                  <h4 className="font-semibold text-azul-profundo">Pago:</h4>
                  <div className="flex items-start gap-2 bg-[#005080]/10 p-3 rounded-lg">
                    <CreditCard className="h-4 w-4 text-[#005080] mt-0.5" />
                    <div className="flex-1">
                      <p className="text-sm text-azul-profundo">
                        Método: {paymentLabel(order)}
                      </p>
                      {order.mercadopago_payment_id && (
                        <p className="text-xs text-[#16345F] mt-1">
                          ID de Pago: {order.mercadopago_payment_id}
                        </p>
                      )}
                      <p className="text-xs text-azul-profundo mt-1">
                        Moneda: {order.currency}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="account-secondary"
                    onClick={() => setSelectedOrder(selectedOrder === order.id ? null : order.id)}
                  >
                    <Eye className="h-4 w-4 mr-2" />
                    Ver Detalles
                  </Button>
                  
                  {['paid','partially_refunded','refunded'].includes(order.payment_status) && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="account-secondary"
                      asChild
                    >
                      <a href={`/api/orders/${order.id}/invoice`}><Download className="h-4 w-4 mr-2" />DESCARGAR FACTURA</a>
                    </Button>
                  )}
                  
                  {order.status === 'completed' && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="account-secondary"
                      onClick={() => router.push('/productos')}
                    >
                      <CheckCircle className="h-4 w-4 mr-2" />
                      Recomprar
                    </Button>
                  )}
                </div>

                {/* Expanded Details */}
                {selectedOrder === order.id && (
                  <div className="mt-4 p-4 bg-[#F5F8FA] rounded-lg space-y-3">
                    <h5 className="font-semibold text-azul-profundo">Detalles del Pedido</h5>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="font-medium text-[#16345F]">Método de Pago:</p>
                        <p className="text-azul-profundo">{paymentLabel(order)}</p>
                      </div>
                      {order.subtotal != null && (
                        <div>
                          <p className="font-medium text-[#16345F]">Subtotal de productos</p>
                          <p className="text-azul-profundo">{formatPrice(order.subtotal)}</p>
                        </div>
                      )}
                      {order.shipping_amount != null && (
                        <div>
                          <p className="font-medium text-[#16345F]">Envío</p>
                          <p className="text-azul-profundo">
                            {order.shipping_carrier_name && `${order.shipping_carrier_name} · `}
                            {formatPrice(order.shipping_amount)}
                          </p>
                        </div>
                      )}
                      {Boolean(order.discount_amount) && order.discount_amount != null && (
                        <div>
                          <p className="font-medium text-[#16345F]">Descuentos</p>
                          <p className="text-azul-profundo">{formatPrice(order.discount_amount)}</p>
                        </div>
                      )}
                      <div>
                        <p className="font-medium text-[#16345F]">Moneda:</p>
                        <p className="text-azul-profundo">{order.currency}</p>
                      </div>
                    </div>
                    
                    {(order.order_gift || order.point_reward) && (
                      <ul className="space-y-1 text-sm text-azul-profundo">
                        {order.order_gift && (
                          <li>Regalo por monto · {order.order_gift.product}{order.order_gift.variety && ` · ${order.order_gift.variety}`}</li>
                        )}
                        {order.point_reward && (
                          <li>
                            Canje · {order.point_reward.product}{order.point_reward.variety && ` · ${order.point_reward.variety}`}
                            {" · "}{order.point_reward.points.toLocaleString("es-AR")} puntos
                          </li>
                        )}
                      </ul>
                    )}

                    <div className="flex justify-end pt-2 border-t border-gray-200">
                      <div className="text-right">
                        <p className="font-semibold text-azul-profundo">
                          Total: {formatPrice(order.total_amount)}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Reorder Section */}
      {orders.length > 0 && (
        <Card 
          className="shadow-alkimya border-0 overflow-hidden"
          style={{ 
            borderRadius: '0px 15px',
            backgroundColor: '#FFFFFF'
          }}
        >
          <CardHeader>
            <CardTitle className="text-azul-profundo">¿Necesitas algo más?</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[#16345F]">
                  Explora nuestros productos biocosmecéticos artesanales
                </p>
              </div>
              <Button className="account-primary">
                Explorar Productos
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
