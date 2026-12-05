package com.petrotrend.PetroTrend.entities;

import com.petrotrend.PetroTrend.enums.Currency;
import com.petrotrend.PetroTrend.enums.FuelSymbol;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.Id;
import org.springframework.data.relational.core.mapping.Table;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Table("fuel_prices")
public class FuelPrice {
    @Id
    private UUID id;

    private FuelSymbol fuelSymbol;

    private Currency currency;

    private BigDecimal price;

    private LocalDate date;

    private String source;

    @CreatedDate
    private Instant createdAt;
}
