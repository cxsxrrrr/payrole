from rest_framework.pagination import PageNumberPagination


class StandardResultsSetPagination(PageNumberPagination):
    """Paginación estándar: 10 por página, con `page_size` opcional (máx. 100)
    para catálogos completos (cuentas, categorías, métodos, servicios)."""

    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 100
