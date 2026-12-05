package com.petrotrend.PetroTrend.repositories;

import com.petrotrend.PetroTrend.entities.FuelPrice;
import com.petrotrend.PetroTrend.enums.Currency;
import com.petrotrend.PetroTrend.enums.FuelSymbol;
import org.springframework.data.jdbc.repository.query.Modifying;
import org.springframework.data.jdbc.repository.query.Query;
import org.springframework.data.repository.ListCrudRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Repository
public interface FuelPriceRepository extends ListCrudRepository<FuelPrice, UUID>, FuelPriceRepositoryCustom {

    Optional<FuelPrice> findByFuelSymbolAndCurrencyAndDate(FuelSymbol fuelSymbol, Currency currency, LocalDate date);

    @Query("SELECT * FROM fuel_prices WHERE date BETWEEN :from AND :to ORDER BY date DESC")
    List<FuelPrice> findInDateRange(LocalDate from, LocalDate to);

    @Modifying
    @Query("DELETE FROM fuel_prices WHERE date BETWEEN :from AND :to")
    void deleteInDateRange(LocalDate from, LocalDate to);

    @Query("""
            SELECT DISTINCT ON (fuel_symbol, currency) * FROM fuel_prices
            WHERE fuel_symbol IN (:fuelSymbols)
            ORDER BY fuel_symbol, currency, date DESC, created_at DESC""")
    List<FuelPrice> findLatestPerFuel(Set<FuelSymbol> fuelSymbols);
}
