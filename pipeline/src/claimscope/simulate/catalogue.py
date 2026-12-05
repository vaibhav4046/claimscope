"""Vehicle catalogue: make, model, approximate new price in GBP and relative popularity."""

from __future__ import annotations

from typing import Final, NamedTuple


class VehicleModel(NamedTuple):
    make: str
    model: str
    new_price: int
    popularity: float


VEHICLES: Final = (
    VehicleModel("Ford", "Fiesta", 17500, 9.0),
    VehicleModel("Ford", "Focus", 24000, 6.0),
    VehicleModel("Ford", "Kuga", 32000, 3.0),
    VehicleModel("Vauxhall", "Corsa", 17000, 8.0),
    VehicleModel("Vauxhall", "Astra", 23000, 5.0),
    VehicleModel("Volkswagen", "Golf", 26000, 6.0),
    VehicleModel("Volkswagen", "Polo", 18500, 5.0),
    VehicleModel("Volkswagen", "Tiguan", 34000, 2.5),
    VehicleModel("BMW", "3 Series", 38000, 3.5),
    VehicleModel("BMW", "1 Series", 28000, 2.5),
    VehicleModel("BMW", "X3", 49000, 1.5),
    VehicleModel("Audi", "A3", 29000, 3.5),
    VehicleModel("Audi", "A4", 36000, 2.5),
    VehicleModel("Audi", "Q5", 47000, 1.5),
    VehicleModel("Mercedes-Benz", "A Class", 30000, 3.0),
    VehicleModel("Mercedes-Benz", "C Class", 40000, 2.5),
    VehicleModel("Toyota", "Yaris", 19000, 4.0),
    VehicleModel("Toyota", "Corolla", 27000, 3.0),
    VehicleModel("Toyota", "RAV4", 38000, 2.0),
    VehicleModel("Nissan", "Qashqai", 29000, 5.0),
    VehicleModel("Nissan", "Juke", 23000, 3.0),
    VehicleModel("Nissan", "Leaf", 31000, 1.2),
    VehicleModel("Honda", "Civic", 26000, 3.0),
    VehicleModel("Honda", "Jazz", 21000, 2.0),
    VehicleModel("Hyundai", "i10", 15000, 2.5),
    VehicleModel("Hyundai", "Tucson", 33000, 2.5),
    VehicleModel("Kia", "Sportage", 31000, 3.0),
    VehicleModel("Kia", "Picanto", 14500, 2.0),
    VehicleModel("Peugeot", "208", 19500, 3.5),
    VehicleModel("Peugeot", "3008", 33000, 2.0),
    VehicleModel("Renault", "Clio", 18000, 3.5),
    VehicleModel("Skoda", "Octavia", 27000, 3.0),
    VehicleModel("Skoda", "Fabia", 17500, 2.0),
    VehicleModel("Mini", "Cooper", 23000, 2.5),
    VehicleModel("Land Rover", "Discovery Sport", 46000, 1.2),
    VehicleModel("Volvo", "XC40", 38000, 1.5),
    VehicleModel("Tesla", "Model 3", 42000, 1.2),
    VehicleModel("Citroen", "C3", 17000, 2.0),
    VehicleModel("Fiat", "500", 16500, 2.0),
    VehicleModel("Mazda", "CX-5", 32000, 1.5),
)

COLOURS: Final = ("black", "white", "silver", "grey", "blue", "red", "green", "dark blue")

PLATE_LETTERS: Final = "ABCDEFGHJKLMNOPRSTUVWXY"
