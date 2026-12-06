from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from ..accounts.router import CompletedAccount, Database, private_response
from ..interest.schemas import Page
from . import repository
from .schemas import Deal, Negotiation, NewOffer, Offer, OfferAction

router = APIRouter(tags=["Deal negotiation"], dependencies=[Depends(private_response)])
PageLimit = Annotated[int, Query(ge=1, le=100)]
PageOffset = Annotated[int, Query(ge=0)]


@router.get("/conversations/{conversation_id}/negotiation")
def negotiation(
    conversation_id: UUID, account: CompletedAccount, database: Database,
    limit: PageLimit = 10, offset: PageOffset = 0,
) -> Negotiation:
    return repository.negotiation(database, account.id, str(conversation_id), limit, offset)


@router.post("/conversations/{conversation_id}/offers")
def make_offer(conversation_id: UUID, form: NewOffer, account: CompletedAccount, database: Database) -> Offer:
    return repository.make_offer(database, account.id, str(conversation_id), form)


@router.patch("/conversations/{conversation_id}/offers/{offer_id}")
def respond(
    conversation_id: UUID, offer_id: UUID, form: OfferAction, account: CompletedAccount, database: Database,
) -> Offer:
    return repository.respond(database, account.id, str(conversation_id), str(offer_id), form.action)


@router.get("/deals")
def deals(account: CompletedAccount, database: Database, limit: PageLimit = 20, offset: PageOffset = 0) -> Page[Deal]:
    return repository.list_deals(database, account.id, limit, offset)


@router.get("/deals/{deal_id}")
def deal(deal_id: UUID, account: CompletedAccount, database: Database) -> Deal:
    return repository.get_deal(database, account.id, str(deal_id))
