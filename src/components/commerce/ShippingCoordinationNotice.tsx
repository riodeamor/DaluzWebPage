import { Button } from "@/components/ui/button";

const message = encodeURIComponent("Hola, quisiera coordinar el envío de mi pedido.");

export default function ShippingCoordinationNotice() {
  return <section className="space-y-2 rounded-md border border-current/20 p-3" aria-label="Envío a coordinar">
    <p className="font-semibold">Envío a coordinar</p>
    <p>Escribinos para consultar el costo y las opciones de entrega a tu código postal.</p>
    <div className="flex flex-wrap gap-2">
      <Button asChild size="sm" variant="outline">
        <a href={`https://wa.me/5493512344580?text=${message}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
      </Button>
      <Button asChild size="sm" variant="outline">
        <a href={`mailto:contacto@daluzconsciente.com?subject=Env%C3%ADo%20a%20coordinar&body=${message}`}>Enviar correo</a>
      </Button>
    </div>
  </section>;
}
